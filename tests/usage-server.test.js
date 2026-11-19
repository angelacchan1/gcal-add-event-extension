// The usage server (server/src/worker.js), run against a real SQLite database through a small
// stand-in for Cloudflare D1, so the SQL is checked too.
const { test, describe, before, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

let sqlite = null;
try {
  sqlite = require("node:sqlite");
} catch {
  // Older Node versions: the SQL tests are skipped.
}

const SCHEMA = fs.readFileSync(path.join(__dirname, "..", "server", "schema.sql"), "utf8");
const ID_A = "3b241101-e2bb-4255-8caf-4136c566a962";
const ID_B = "9f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const TOKEN = "a-long-admin-token-for-tests";

/** A Cloudflare D1-shaped wrapper around node:sqlite. */
function createD1() {
  const database = new sqlite.DatabaseSync(":memory:");
  database.exec(SCHEMA);
  return wrapD1(database);
}

/** @param {any} database a node:sqlite database */
function wrapD1(database) {
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    run: async () => (database.prepare(sql).run(...params), { success: true }),
    first: async () => database.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: database.prepare(sql).all(...params) }),
  });
  return {
    database,
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      database.exec("BEGIN");
      try {
        const results = [];
        for (const item of statements) results.push(await item.run());
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

let worker;
before(async () => {
  worker = await import("../server/src/worker.js");
});

const ping = (body, init = {}) =>
  new Request("https://usage.example/v1/ping", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
const statsRequest = (token) =>
  new Request("https://usage.example/v1/stats", { headers: token ? { Authorization: `Bearer ${token}` } : {} });

describe("validatePing", () => {
  test("accepts a random install ID, a version, and whether it was used", () => {
    assert.deepEqual(worker.validatePing({ id: ID_A, version: "0.6.0", used: true }), {
      id: ID_A,
      version: "0.6.0",
      used: true,
      features: 0,
      os: "",
    });
    assert.deepEqual(worker.validatePing({ id: ID_A, version: "1.2" }), {
      id: ID_A,
      version: "1.2",
      used: false,
      features: 0,
      os: "",
    });
  });

  test("accepts feature bits and the computer's kind", () => {
    assert.deepEqual(worker.validatePing({ id: ID_A, version: "0.8.0", used: true, features: 160, os: "mac" }), {
      id: ID_A,
      version: "0.8.0",
      used: true,
      features: 160,
      os: "mac",
    });
  });

  test("rejects anything else", () => {
    for (const body of [
      null,
      "text",
      { id: "not-a-uuid", version: "0.6.0" },
      { id: ID_A.toUpperCase(), version: "0.6.0" },
      { id: ID_A, version: "<script>" },
      { id: ID_A, version: "0.6.0", used: "yes" },
      { version: "0.6.0" },
      { id: ID_A, version: "0.6.0", features: 256 },
      { id: ID_A, version: "0.6.0", features: 1.5 },
      { id: ID_A, version: "0.6.0", features: "highlight" },
      { id: ID_A, version: "0.6.0", os: "Macintosh; Intel Mac OS X 10_15_7" },
    ]) {
      assert.equal(worker.validatePing(body), null, JSON.stringify(body));
    }
  });
});

describe("usage server", { skip: !sqlite && "node:sqlite isn't available" }, () => {
  let env;
  beforeEach((context) => {
    env = { DB: createD1(), GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com", ADMIN_EMAILS: "admin@gmail.com" };
    context.mock.method(globalThis, "fetch", async (url, init) => {
      if (String(url).includes("tokeninfo")) {
        const token = new URL(url).searchParams.get("access_token");
        return token === TOKEN || token === "user-token"
          ? Response.json({ aud: env.GOOGLE_CLIENT_ID, sub: token === TOKEN ? "100" : "200", expires_in: 3600 })
          : Response.json({}, { status: 401 });
      }
      const admin = init.headers.Authorization === `Bearer ${TOKEN}`;
      return Response.json({
        sub: admin ? "100" : "200",
        email: admin ? "admin@gmail.com" : "user@gmail.com",
        email_verified: true,
      });
    });
  });

  test("operations counters are private, schema-backed, and never accessible to ordinary accounts", async () => {
    const request = (token) =>
      new Request("https://usage.example/v1/ops", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    assert.equal((await worker.default.fetch(request(""), env)).status, 401);
    assert.equal((await worker.default.fetch(request("user-token"), env)).status, 403);
    env.DB.database
      .prepare("INSERT INTO ops_daily (day,service,status,count) VALUES (date('now'),'worker',503,20)")
      .run();
    const response = await worker.default.fetch(request(TOKEN), env);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(
      data.rows.some((row) => row.service === "worker" && row.status === 503),
      true
    );
    assert.equal(data.alerts.length > 0, true);
    assert.equal(JSON.stringify(data).includes("admin@gmail.com"), false);
  });

  test("health probes read the database and diagnostic bodies reject text, tokens and malformed JSON", async () => {
    assert.equal((await worker.default.fetch(new Request("https://usage.example/v1/health"), env)).status, 200);
    const report = (body) =>
      new Request("https://usage.example/v1/service-status", {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}` },
        body,
      });
    assert.equal((await worker.default.fetch(report("{not JSON"), env)).status, 400);
    assert.equal((await worker.default.fetch(report("null"), env)).status, 400);
    assert.equal(
      (
        await worker.default.fetch(
          report(JSON.stringify({ service: "calendar", status: 503, text: "private", token: "secret" })),
          env
        )
      ).status,
      400
    );
    assert.equal(
      (await worker.default.fetch(report(JSON.stringify({ service: "captured-text", status: 500 })), env)).status,
      400
    );
    assert.equal(
      (await worker.default.fetch(report(JSON.stringify({ service: "calendar", status: 503 })), env)).status,
      204
    );
  });

  test("answers CORS preflight for extension pages", async () => {
    const response = await worker.default.fetch(
      new Request("https://usage.example/v1/stats", { method: "OPTIONS" }),
      env
    );
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/);
  });

  test("records a ping without storing anything but the ID, version, day, feature bits, and device kind", async () => {
    const response = await worker.default.fetch(
      ping({ id: ID_A, version: "0.6.0", used: true, features: 9, os: "win" }),
      env
    );
    assert.equal(response.status, 204);
    const rows = env.DB.database.prepare("SELECT * FROM daily").all();
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0]).sort(), ["day", "features", "install_id", "os", "used", "version"]);
    assert.equal(rows[0].used, 1);
    assert.equal(rows[0].features, 9);
    assert.equal(rows[0].os, "win");
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1);
  });

  test("counts each install once a day, keeps 'used' once it's set, and adds up the day's features", async () => {
    await worker.default.fetch(ping({ id: ID_A, version: "0.6.0", used: true, features: 1, os: "mac" }), env);
    await worker.default.fetch(ping({ id: ID_A, version: "0.6.1", used: false, features: 32 }), env);
    const rows = env.DB.database.prepare("SELECT * FROM daily").all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].used, 1);
    assert.equal(rows[0].version, "0.6.1");
    assert.equal(rows[0].features, 33);
    assert.equal(rows[0].os, "mac", "an empty os doesn't erase the known one");
  });

  test("before the database update, pings and stats still work the old way", async () => {
    const legacy = new sqlite.DatabaseSync(":memory:");
    legacy.exec(
      "CREATE TABLE installs (install_id TEXT PRIMARY KEY, first_day TEXT NOT NULL);" +
        "CREATE TABLE daily (install_id TEXT NOT NULL, day TEXT NOT NULL, version TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (install_id, day));"
    );
    env.DB = wrapD1(legacy);
    assert.equal(
      (await worker.default.fetch(ping({ id: ID_A, version: "0.8.0", used: true, features: 129, os: "mac" }), env))
        .status,
      204
    );
    assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM daily WHERE used = 1").get().n, 1);
    const stats = await worker.readStats(env.DB, new Date(), { os: "mac" });
    assert.equal(stats.needsUpdate, true);
    assert.equal(stats.activeToday, 1, "the device filter is ignored until the update");
    assert.deepEqual(stats.features, []);
  });

  test("rejects bad pings", async () => {
    assert.equal((await worker.default.fetch(ping({ id: "nope", version: "0.6.0" }), env)).status, 400);
    assert.equal((await worker.default.fetch(ping("{not json"), env)).status, 400);
    assert.equal((await worker.default.fetch(ping("x".repeat(600)), env)).status, 413);
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM daily").get().n, 0);
  });

  test("stats require a Google-authenticated admin", async () => {
    assert.equal((await worker.default.fetch(statsRequest(""), env)).status, 401);
    assert.equal((await worker.default.fetch(statsRequest("wrong"), env)).status, 401);
    assert.equal((await worker.default.fetch(statsRequest("user-token"), env)).status, 403);
    const notSetUp = await worker.default.fetch(statsRequest(TOKEN), { DB: env.DB });
    assert.equal(notSetUp.status, 503);
  });

  test("account records are isolated by verified Google subject, not a supplied account ID", async () => {
    const record = {
      id: "event-a",
      addedOn: "2026-10-05",
      eventDate: "2026-10-12",
      category: "work",
      inputType: "syllabus",
      account_id: "200",
      title: "Never store this",
    };
    const write = await worker.default.fetch(
      new Request("https://usage.example/v1/me/events", {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify(record),
      }),
      env
    );
    assert.equal(write.status, 204);
    const read = (token) =>
      worker.default.fetch(
        new Request("https://usage.example/v1/me/events?account_id=100", {
          headers: { Authorization: `Bearer ${token}` },
        }),
        env
      );
    const adminRecords = await (await read(TOKEN)).json();
    assert.equal(adminRecords.length, 1);
    assert.equal(adminRecords[0].inputType, "syllabus");
    assert.equal(adminRecords[0].title, undefined);
    assert.equal(adminRecords[0].account_id, undefined);
    assert.deepEqual(await (await read("user-token")).json(), []);
    assert.equal((await read("wrong")).status, 401);
    const deletion = new Request("https://usage.example/v1/me/events", {
      method: "DELETE",
      headers: { Authorization: "Bearer user-token" },
    });
    assert.equal((await worker.default.fetch(deletion, env)).status, 204);
    assert.equal((await (await read(TOKEN)).json()).length, 1);
  });

  test("deletes one record (Undo) only from the signed-in account", async () => {
    const insert = env.DB.database.prepare(
      "INSERT INTO account_events (account_id, id, added_on, record) VALUES (?, ?, ?, '{}')"
    );
    insert.run("100", "undo-me", "2026-10-01");
    insert.run("100", "keep-me", "2026-10-01");
    insert.run("200", "undo-me", "2026-10-01");
    const remove = (id, token = TOKEN) =>
      worker.default.fetch(
        new Request(`https://usage.example/v1/me/events?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }),
        env
      );
    assert.equal((await remove("undo-me")).status, 204);
    assert.equal((await remove("bad id!")).status, 400);
    const ids = env.DB.database.prepare("SELECT account_id, id FROM account_events ORDER BY account_id, id").all();
    assert.deepEqual(
      ids.map((row) => `${row.account_id}:${row.id}`),
      ["100:keep-me", "200:undo-me"]
    );
  });

  test("keeps only each account's newest records", async () => {
    const insert = env.DB.database.prepare(
      "INSERT INTO account_events (account_id, id, added_on, record) VALUES (?, ?, ?, '{}')"
    );
    insert.run("100", "old", "2026-10-01");
    insert.run("100", "middle", "2026-10-02");
    insert.run("100", "new", "2026-10-03");
    insert.run("200", "other", "2026-09-01");
    await worker.pruneAccountEvents(env.DB, "100", 2).run();
    const ids = env.DB.database.prepare("SELECT account_id, id FROM account_events ORDER BY account_id, id").all();
    assert.deepEqual(
      ids.map((row) => `${row.account_id}:${row.id}`),
      ["100:middle", "100:new", "200:other"]
    );
  });

  test("stats count installs and active users", async () => {
    await worker.default.fetch(ping({ id: ID_A, version: "0.6.0", used: true }), env);
    await worker.default.fetch(ping({ id: ID_B, version: "0.5.0", used: false }), env); // installed, not used yet
    const response = await worker.default.fetch(statsRequest(TOKEN), env);
    assert.equal(response.status, 200);
    const stats = await response.json();
    assert.equal(stats.installs, 2);
    assert.equal(stats.newInstalls, 2);
    assert.equal(stats.activeToday, 1);
    assert.equal(stats.active7, 1);
    assert.equal(stats.active30, 1);
    assert.equal(stats.byDay.length, worker.HISTORY_DAYS);
    assert.deepEqual(stats.byDay.at(-1), { day: stats.today, users: 1 });
    assert.deepEqual(stats.versions, [
      { version: "0.6.0", users: 1 },
      { version: "0.5.0", users: 1 },
    ]);
  });

  test("active-user windows count each person once", async () => {
    const now = new Date("2026-10-05T12:00:00Z");
    const day = (offset) => worker.utcDay(new Date(now.getTime() - offset * 86_400_000));
    const insert = env.DB.database.prepare("INSERT INTO daily (install_id, day, version, used) VALUES (?, ?, ?, ?)");
    insert.run(ID_A, day(0), "0.6.0", 1);
    insert.run(ID_A, day(3), "0.6.0", 1); // same person earlier in the week
    insert.run(ID_B, day(10), "0.6.0", 1); // within 30 days, not 7
    const stats = await worker.readStats(env.DB, now);
    assert.equal(stats.activeToday, 1);
    assert.equal(stats.active7, 1);
    assert.equal(stats.active30, 2);
    assert.equal(stats.byDay.find((row) => row.day === day(3)).users, 1);
  });

  test("nightly clean-up removes old daily rows but keeps installs", async () => {
    const now = new Date("2026-10-05T12:00:00Z");
    env.DB.database.prepare("INSERT INTO installs VALUES (?, ?)").run(ID_A, "2026-01-01");
    const insert = env.DB.database.prepare("INSERT INTO daily (install_id, day, version, used) VALUES (?, ?, ?, ?)");
    insert.run(ID_A, "2026-01-01", "0.5.0", 1);
    insert.run(ID_A, "2026-10-01", "0.6.0", 1);
    await worker.pruneOldRows(env.DB, now);
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM daily").get().n, 1);
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1);
  });

  describe("abuse protection", () => {
    test("refuses account floods before Google authentication", async () => {
      const response = await worker.default.fetch(
        new Request("https://usage.example/v1/auth/me", { headers: { "CF-Connecting-IP": "192.0.2.108" } }),
        { ...env, REQUEST_LIMITER: { limit: async () => ({ success: false }) } }
      );
      assert.equal(response.status, 429);
      assert.equal(response.headers.get("Retry-After"), "60");
      assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
    });
    test("limits authenticated accounts before database operations", async () => {
      const response = await worker.default.fetch(
        new Request("https://usage.example/v1/me/events", { headers: { Authorization: `Bearer ${TOKEN}` } }),
        { ...env, ACCOUNT_LIMITER: { limit: async () => ({ success: false }) } }
      );
      assert.equal(response.status, 429);
    });
    test("limits actual UTF-8 body bytes, not just characters or Content-Length", async () => {
      const response = await worker.default.fetch(ping("🌟".repeat(160)), env);
      assert.equal(response.status, 413);
    });
    test("binding errors return an error rather than accepting unprotected pings", async () => {
      const response = await worker.default.fetch(
        ping({ id: ID_A, version: "0.9.0", used: true }, { headers: { "CF-Connecting-IP": "192.0.2.109" } }),
        {
          ...env,
          PING_LIMITER: {
            limit: async () => {
              throw new Error("unavailable");
            },
          },
        }
      );
      assert.equal(response.status, 500);
      assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 0);
    });
    test("a connection can send 60 pings a minute; more are refused, and the next minute starts fresh", () => {
      const minute = Date.parse("2026-10-07T12:00:00Z");
      for (let count = 1; count <= worker.PINGS_PER_MINUTE; count += 1) {
        assert.equal(worker.allowPing("203.0.113.7", minute + count), true);
      }
      assert.equal(worker.allowPing("203.0.113.7", minute + 100), false);
      assert.equal(worker.allowPing("198.51.100.2", minute + 100), true, "another connection isn't affected");
      assert.equal(worker.allowPing("203.0.113.7", minute + 60_000), true, "a new minute");
    });

    test("a flood of pings is answered with 429 and not counted", async () => {
      const flood = (id) =>
        worker.default.fetch(
          ping(
            { id, version: "0.8.3", used: true },
            { headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.44" } }
          ),
          env
        );
      const statuses = [];
      for (let index = 0; index < worker.PINGS_PER_MINUTE + 5; index += 1) {
        const id = `3b241101-e2bb-4255-8caf-${String(index).padStart(12, "0")}`;
        statuses.push((await flood(id)).status);
      }
      // Every accepted ping is a new fake install; the ones past the limit never reach the database.
      const accepted = statuses.filter((status) => status === 204).length;
      assert.ok(statuses.includes(429));
      const installs = env.DB.database.prepare("SELECT COUNT(*) AS n FROM installs").get().n;
      assert.equal(installs, accepted);
    });

    test("uses Cloudflare's rate limiter when it's set up", async () => {
      const limited = { ...env, PING_LIMITER: { limit: async () => ({ success: false }) } };
      const response = await worker.default.fetch(
        ping(
          { id: ID_A, version: "0.8.3", used: true },
          { headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.99" } }
        ),
        limited
      );
      assert.equal(response.status, 429);
    });
  });

  describe("product analytics", () => {
    const NOW = new Date("2026-10-07T12:00:00Z"); // a Wednesday
    const day = (offset) => worker.utcDay(new Date(NOW.getTime() - offset * 86_400_000));
    const ID_C = "5c1e0b2a-3d4f-4a5b-9c6d-7e8f9a0b1c2d";
    const ID_D = "6d2f1c3b-4e5a-4b6c-8d7e-8f9a0b1c2d3e";
    function seed() {
      const install = env.DB.database.prepare("INSERT INTO installs (install_id, first_day) VALUES (?, ?)");
      const daily = env.DB.database.prepare(
        "INSERT INTO daily (install_id, day, version, used, features, os) VALUES (?, ?, ?, ?, ?, ?)"
      );
      // A: installed 3 weeks ago on a Mac, active every week since, added events with one click.
      install.run(ID_A, day(21));
      for (const offset of [21, 14, 7, 0]) daily.run(ID_A, day(offset), "0.8.0", 1, 1 | 32 | 128, "mac");
      // B: installed 10 days ago on Windows, used once (a screenshot), never came back.
      install.run(ID_B, day(10));
      daily.run(ID_B, day(10), "0.7.0", 1, 2 | 128, "win");
      // C: installed today on a Chromebook, hasn't used it yet.
      install.run(ID_C, day(0));
      daily.run(ID_C, day(0), "0.8.0", 0, 0, "cros");
      // D: an old install, active 40 days ago and not since (churned).
      install.run(ID_D, day(80));
      daily.run(ID_D, day(80), "0.6.0", 1, 8, "mac");
      daily.run(ID_D, day(40), "0.6.0", 1, 8 | 16, "mac");
    }

    test("DAU, MAU, stickiness, and the previous period", async () => {
      seed();
      const stats = await worker.readStats(env.DB, NOW, { days: 30 });
      assert.equal(stats.activeToday, 1);
      assert.equal(stats.active30, 2);
      assert.equal(stats.activeRange, 2);
      assert.equal(stats.byDay.length, 30);
      assert.equal(stats.dauAverage, 0.2); // 5 active user-days / 30 days, rounded
      assert.equal(stats.stickiness, 8); // (5 user-days / 30) / 2 MAU, rounded only at the end
      assert.equal(stats.activePrevious, 1, "D was active 31–60 days ago");
    });

    test("stickiness uses unrounded 30-day activity for every selected range", async () => {
      seed();
      for (const days of [7, 30, 90]) {
        const stats = await worker.readStats(env.DB, NOW, { days });
        assert.equal(stats.active30, 2);
        assert.equal(stats.stickiness, 8);
      }
    });

    test("churn: active 31–60 days ago but not in the last 30", async () => {
      seed();
      const stats = await worker.readStats(env.DB, NOW, { days: 30 });
      assert.deepEqual(stats.churn, { base: 1, churned: 1, rate: 100 });
    });

    test("stickiness uses the same unrounded 30-day window for every range", async () => {
      seed();
      for (const days of [7, 30, 90]) {
        const stats = await worker.readStats(env.DB, NOW, { days });
        assert.equal(stats.stickiness, 8);
        assert.ok(stats.stickiness >= 0 && stats.stickiness <= 100);
      }
    });

    test("weekly retention cohorts", async () => {
      seed();
      const { retention } = await worker.readStats(env.DB, NOW, { days: 30 });
      const byStart = Object.fromEntries(retention.cohorts.map((cohort) => [cohort.start, cohort]));
      assert.deepEqual(byStart["2026-09-14"].weeks.slice(0, 4), [100, 100, 100, 100], "A came back every week");
      assert.equal(byStart["2026-09-14"].weeks[4], null, "a week that hasn't started");
      assert.deepEqual(
        byStart["2026-09-21"].weeks.slice(0, 3),
        [100, 0, null],
        "B (installed Sunday the 27th) never came back, and hasn't reached a third week yet"
      );
      assert.deepEqual(byStart["2026-10-05"].weeks.slice(0, 2), [0, null], "C installed but hasn't used it");
      assert.equal(retention.week1, 50);
    });

    test("retention only counts people who have reached the week", () => {
      // Monday's install is in its second week; Sunday's (same calendar week) won't be until next Sunday.
      const now = new Date("2026-10-13T12:00:00Z");
      const retention = worker.buildRetention(
        [
          { first_day: "2026-10-05", users: 1 },
          { first_day: "2026-10-11", users: 1 },
        ],
        [
          { first_day: "2026-10-05", week: 0, users: 1 },
          { first_day: "2026-10-05", week: 1, users: 1 },
          { first_day: "2026-10-11", week: 0, users: 1 },
        ],
        now
      );
      assert.deepEqual(retention.cohorts[0].weeks.slice(0, 3), [100, 100, null]);
      assert.equal(retention.week1, 100, "Sunday's install isn't counted as gone before its second week");
      assert.equal(retention.week4, null);
    });

    test("no comparison with a previous period that's already been deleted", async () => {
      seed();
      assert.equal(typeof (await worker.readStats(env.DB, NOW, { days: 30 })).activePrevious, "number");
      const quarter = await worker.readStats(env.DB, NOW, { days: 90 });
      assert.equal(
        quarter.activePrevious,
        null,
        `the 90 days before the last 90 are past ${worker.RETENTION_DAYS} days`
      );
    });

    test("feature adoption and the onboarding funnel", async () => {
      seed();
      const stats = await worker.readStats(env.DB, NOW, { days: 30 });
      const adoption = Object.fromEntries(stats.features.map((feature) => [feature.id, feature.users]));
      assert.deepEqual(adoption, {
        highlight: 1,
        screenshot: 1,
        image: 0,
        text: 0,
        syllabus: 0,
        oneClick: 1,
        share: 0,
      });
      assert.deepEqual(
        stats.funnel.map((step) => `${step.id}:${step.users}`),
        ["installed:3", "tried:2", "added:2", "returned:1", "oneClick:1"]
      );
    });

    test("returning without adding does not inflate the onboarding funnel", async () => {
      seed();
      const daily = env.DB.database.prepare(
        "INSERT INTO daily (install_id, day, version, used, features, os) VALUES (?, ?, ?, ?, ?, ?)"
      );
      env.DB.database.prepare("UPDATE installs SET first_day = ? WHERE install_id = ?").run(day(5), ID_C);
      daily.run(ID_C, day(5), "0.8.3", 1, 1, "cros");
      daily.run(ID_C, day(4), "0.8.3", 1, 1, "cros");
      const stats = await worker.readStats(env.DB, NOW, { days: 30 });
      const counts = stats.funnel.map((step) => step.users);
      assert.equal(stats.funnel.find((step) => step.id === "returned").users, 1);
      assert.ok(counts.every((count, index) => index === 0 || count <= counts[index - 1]));
    });

    test("filters by device, version, and new or returning users", async () => {
      seed();
      const mac = await worker.readStats(env.DB, NOW, { days: 90, os: "mac" });
      assert.equal(mac.activeRange, 2, "A and D");
      assert.deepEqual(mac.platforms, [{ os: "mac", users: 2 }]);
      const version = await worker.readStats(env.DB, NOW, { days: 90, version: "0.7.0" });
      assert.equal(version.activeRange, 1);
      const newUsers = await worker.readStats(env.DB, NOW, { days: 7, users: "new" });
      assert.equal(newUsers.activeRange, 0, "C, the only new install this week, hasn't used it");
      const returning = await worker.readStats(env.DB, NOW, { days: 7, users: "returning" });
      assert.equal(returning.activeRange, 1);
      assert.deepEqual(mac.options.platforms, ["cros", "mac", "win"], "filter choices ignore the filter");
    });

    test("the stats address takes the filters, and ignores bad ones", async () => {
      seed();
      assert.deepEqual(worker.parseFilters(new URLSearchParams("days=90&users=new&os=win&version=0.7.0")), {
        days: 90,
        users: "new",
        os: "win",
        version: "0.7.0",
      });
      assert.deepEqual(worker.parseFilters(new URLSearchParams("days=12&users=vip&os=ios&version=1;drop")), {
        days: 30,
        users: "all",
        os: "",
        version: "",
      });
      const response = await worker.default.fetch(
        new Request("https://usage.example/v1/stats?days=7&os=mac", { headers: { Authorization: `Bearer ${TOKEN}` } }),
        env
      );
      const stats = await response.json();
      assert.equal(stats.byDay.length, 7);
      assert.equal(stats.filters.os, "mac");
    });
  });

  test("unknown routes are 404", async () => {
    const response = await worker.default.fetch(new Request("https://usage.example/admin"), env);
    assert.equal(response.status, 404);
  });
});
