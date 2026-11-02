const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(require("node:path").join(__dirname, "../server/schema.sql"), "utf8"));
  t.after(() => sqlite.close());
  return {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => sqlite.prepare(sql).get(...args),
        run: async () => sqlite.prepare(sql).run(...args),
      }),
    }),
  };
}
const env = {
  GOOGLE_WEB_CLIENT_ID: "web.apps.googleusercontent.com",
  GOOGLE_WEB_CLIENT_SECRET: "server-only-secret",
  GOOGLE_EXTENSION_IDS: "gmhopmfkaekljlpkpmkkehdpfnlmkckc",
};
const body = {
  code: "google-code",
  verifier: "a".repeat(64),
  redirectUri: "https://gmhopmfkaekljlpkpmkkehdpfnlmkckc.chromiumapp.org/google",
};
test("chooser config exposes only public client ID and requires complete setup", async () => {
  const { loginConfig } = await import("../server/src/google-login.js");
  assert.deepEqual(loginConfig(env), { clientId: env.GOOGLE_WEB_CLIENT_ID });
  assert.throws(
    () => loginConfig({}),
    (e) => e.status === 503
  );
});
test("code exchange binds PKCE and an allowlisted extension redirect, keeping secrets server-side", async (t) => {
  const { exchangeGoogleCode } = await import("../server/src/google-login.js");
  const result = await exchangeGoogleCode(body, { ...env, DB: database(t) }, async (url, init) => {
    if (url.includes("tokeninfo"))
      return Response.json({ aud: env.GOOGLE_WEB_CLIENT_ID, sub: "user-1", expires_in: 3600 });
    if (url.includes("userinfo"))
      return Response.json({ sub: "user-1", email: "test@example.com", email_verified: true, name: "Test" });
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(init.body.get("client_secret"), env.GOOGLE_WEB_CLIENT_SECRET);
    assert.equal(init.body.get("code_verifier"), body.verifier);
    assert.equal(init.body.get("redirect_uri"), body.redirectUri);
    return Response.json({ access_token: "access", token_type: "Bearer", refresh_token: "not-returned" });
  });
  assert.match(result.token, /^sc_session_[0-9a-f]{64}$/);
  assert.equal(result.user.isNewAccount, true);
  assert.equal(result.remember, false);
  assert.ok(!JSON.stringify(result).includes("not-returned"));
  for (const bad of [{ redirectUri: "https://attacker.example/google" }, { verifier: "short" }, { code: "" }])
    await assert.rejects(exchangeGoogleCode({ ...body, ...bad }, env), (e) => e.status === 400);
});
test("upstream exchange errors do not reveal secrets or Google response bodies", async () => {
  const { exchangeGoogleCode } = await import("../server/src/google-login.js");
  await assert.rejects(
    exchangeGoogleCode(body, env, async () => new Response("secret details", { status: 400 })),
    (e) => e.status === 400 && !e.message.includes("secret")
  );
});

test("Worker exposes chooser configuration and rejects an unregistered redirect", async () => {
  const worker = (await import("../server/src/worker.js")).default;
  const config = await worker.fetch(new Request("https://example.com/v1/auth/config"), env);
  assert.equal(config.status, 200);
  assert.deepEqual(await config.json(), { clientId: env.GOOGLE_WEB_CLIENT_ID });
  const missing = await worker.fetch(new Request("https://example.com/v1/auth/config"), {});
  assert.equal(missing.status, 503);
  const exchange = await worker.fetch(
    new Request("https://example.com/v1/auth/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, redirectUri: "https://attacker.example" }),
    }),
    env
  );
  assert.equal(exchange.status, 400);
});
