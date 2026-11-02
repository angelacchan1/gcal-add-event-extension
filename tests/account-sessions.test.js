const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(require("node:path").join(__dirname, "../server/schema.sql"), "utf8"));
  t.after(() => sqlite.close());
  return {
    sqlite,
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => sqlite.prepare(sql).get(...args),
        run: async () => sqlite.prepare(sql).run(...args),
      }),
    }),
  };
}
const user = { id: "google-1", email: "test@example.com", name: "Test", role: "user" };
test("Google identity registration distinguishes new and returning users without duplicate accounts", async (t) => {
  const { createAccountSession } = await import("../server/src/account-sessions.js");
  const db = database(t);
  const first = await createAccountSession(db, user);
  const second = await createAccountSession(db, user);
  assert.equal(first.user.isNewAccount, true);
  assert.equal(second.user.isNewAccount, false);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM accounts").get().n, 1);
  assert.notEqual(first.token, second.token);
  const rows = db.sqlite.prepare("SELECT token_hash FROM account_sessions").all();
  assert.ok(rows.every((row) => row.token_hash !== first.token && row.token_hash !== second.token));
});
test("remembered sessions expire after 30 days, browser sessions after 12 hours, and logout revokes access", async (t) => {
  const { createAccountSession, readAccountSession, revokeAccountSession } =
    await import("../server/src/account-sessions.js");
  const DB = database(t),
    env = { DB, ADMIN_EMAILS: "" },
    now = Date.now();
  const short = await createAccountSession(DB, user, false, now);
  const remembered = await createAccountSession(DB, user, true, now);
  assert.equal(short.expiresAt - now, 12 * 3600000);
  assert.equal(remembered.expiresAt - now, 30 * 86400000);
  assert.equal((await readAccountSession(remembered.token, env, now)).id, user.id);
  await assert.rejects(readAccountSession(short.token, env, short.expiresAt), (e) => e.status === 401);
  await revokeAccountSession(remembered.token, env);
  await assert.rejects(readAccountSession(remembered.token, env, now), (e) => e.status === 401);
});
test("session roles follow current server configuration and forged credentials are rejected", async (t) => {
  const { createAccountSession, readAccountSession } = await import("../server/src/account-sessions.js");
  const DB = database(t),
    result = await createAccountSession(DB, { ...user, role: "admin" });
  assert.equal((await readAccountSession(result.token, { DB, ADMIN_EMAILS: "" })).role, "user");
  assert.equal((await readAccountSession(result.token, { DB, ADMIN_EMAILS: user.email })).role, "admin");
  await assert.rejects(readAccountSession("sc_session_" + "f".repeat(64), { DB }), (e) => e.status === 401);
});
