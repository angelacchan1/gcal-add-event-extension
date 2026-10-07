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
    });
    assert.deepEqual(worker.validatePing({ id: ID_A, version: "1.2" }), { id: ID_A, version: "1.2", used: false });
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

  test("answers CORS preflight for extension pages", async () => {
    const response = await worker.default.fetch(
      new Request("https://usage.example/v1/stats", { method: "OPTIONS" }),
      env
    );
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/);
  });

  test("records a ping without storing anything but the ID, version, and day", async () => {
    const response = await worker.default.fetch(ping({ id: ID_A, version: "0.6.0", used: true }), env);
    assert.equal(response.status, 204);
    const rows = env.DB.database.prepare("SELECT * FROM daily").all();
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0]).sort(), ["day", "install_id", "used", "version"]);
    assert.equal(rows[0].used, 1);
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1);
  });

  test("counts each install once a day, and keeps 'used' once it's set", async () => {
    await worker.default.fetch(ping({ id: ID_A, version: "0.6.0", used: true }), env);
    await worker.default.fetch(ping({ id: ID_A, version: "0.6.1", used: false }), env);
    const rows = env.DB.database.prepare("SELECT * FROM daily").all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].used, 1);
    assert.equal(rows[0].version, "0.6.1");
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
      inputType: "text",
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
    env.DB.database.prepare("INSERT INTO daily VALUES (?, ?, ?, ?)").run(ID_A, "2026-01-01", "0.5.0", 1);
    env.DB.database.prepare("INSERT INTO daily VALUES (?, ?, ?, ?)").run(ID_A, "2026-10-01", "0.6.0", 1);
    await worker.pruneOldRows(env.DB, now);
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM daily").get().n, 1);
    assert.equal(env.DB.database.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1);
  });

  test("unknown routes are 404", async () => {
    const response = await worker.default.fetch(new Request("https://usage.example/admin"), env);
    assert.equal(response.status, 404);
  });
});
