const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
async function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(require("node:path").join(__dirname, "../server/schema.sql"), "utf8"));
  t.after(() => sqlite.close());
  const DB = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => sqlite.prepare(sql).get(...args),
        run: async () => sqlite.prepare(sql).run(...args),
      }),
    }),
    batch: async (statements) => {
      sqlite.exec("BEGIN");
      try {
        for (const statement of statements) await statement.run();
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const sessions = await import("../server/src/account-sessions.js");
  const user = { id: "owner", email: "owner@example.com", name: "Owner", role: "user" };
  const a = await sessions.createAccountSession(DB, user);
  const b = await sessions.createAccountSession(DB, { ...user, id: "other", email: "other@example.com" });
  const worker = (await import("../server/src/worker.js")).default;
  const env = { DB, GOOGLE_CLIENT_ID: "client", ADMIN_EMAILS: "" };
  const call = (path, options = {}, token = a.token, config = {}) =>
    worker.fetch(
      new Request(`https://example.com${path}`, {
        ...options,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      }),
      { ...env, ...config }
    );
  return { sqlite, a, b, call, sessions, env };
}
test("account deletion requires authentication and explicit confirmation", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.call("/v1/me/account", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) }, null)).status,
    401
  );
  assert.equal(
    (await f.call("/v1/me/account", { method: "DELETE", body: JSON.stringify({ confirm: "delete" }) })).status,
    400
  );
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM accounts").get().n, 2);
});
test("deleting an account clears only its data, revokes all its sessions, and preserves anonymous AI budget totals", async (t) => {
  const f = await fixture(t);
  const another = await f.sessions.createAccountSession(f.env.DB, {
    id: "owner",
    email: "owner@example.com",
    name: "Owner",
  });
  for (const id of ["owner", "other"]) {
    f.sqlite.prepare("INSERT INTO account_events VALUES (?, 'event', '2026-11-02', '{}')").run(id);
    f.sqlite.prepare("INSERT INTO ai_daily_usage VALUES ('2026-11-02', ?, 5)").run(id);
  }
  const response = await f.call("/v1/me/account", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) });
  assert.equal(response.status, 204);
  for (const table of ["accounts", "account_events", "account_sessions", "ai_daily_usage"])
    assert.equal(f.sqlite.prepare(`SELECT count(*) AS n FROM ${table} WHERE account_id = 'owner'`).get().n, 0);
  assert.equal(f.sqlite.prepare("SELECT sum(requests) AS n FROM ai_daily_usage").get().n, 10);
  assert.equal((await f.call("/v1/auth/me", {}, f.b.token)).status, 200);
  assert.equal((await f.call("/v1/auth/me", {}, f.a.token)).status, 401);
  assert.equal((await f.call("/v1/auth/me", {}, another.token)).status, 401);
});
test("AI status explains preview access without exposing secrets or calling a model", async (t) => {
  const f = await fixture(t);
  const config = { AI_ALLOWED_EMAILS: "owner@example.com", GEMINI_API_KEY: "server-only-key" };
  assert.equal((await f.call("/v1/ai/status", {}, null, config)).status, 401);
  const owner = await f.call("/v1/ai/status", {}, f.a.token, config);
  assert.equal((await owner.json()).available, true);
  const other = await f.call("/v1/ai/status", {}, f.b.token, config);
  const status = await other.json();
  assert.equal(status.available, false);
  assert.match(status.message, /limited preview/);
  assert.ok(!JSON.stringify(status).includes("server-only-key"));
});
