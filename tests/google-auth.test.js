const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let authenticate, requireAdmin;
before(async () => ({ authenticate, requireAdmin } = await import("../server/src/google-auth.js")));
const env = { GOOGLE_CLIENT_ID: "client.apps.googleusercontent.com", ADMIN_EMAILS: "angelacchan1@gmail.com" };
const request = () => new Request("https://example.com/v1/auth/me", { headers: { Authorization: "Bearer token" } });
const google =
  (info = {}, user = {}) =>
  async (url) =>
    String(url).includes("tokeninfo")
      ? Response.json({ aud: env.GOOGLE_CLIENT_ID, sub: "123", expires_in: 3600, ...info })
      : Response.json({ sub: "123", email: "user@gmail.com", email_verified: true, ...user });

test("only the server allowlist grants admin access", async () => {
  const user = await authenticate(request(), env, google({}, { role: "admin" }));
  assert.equal(user.role, "user");
  assert.throws(
    () => requireAdmin(user),
    (error) => error.status === 403
  );
  const admin = await authenticate(request(), env, google({}, { email: "angelacchan1@gmail.com" }));
  assert.equal(admin.role, "admin");
  requireAdmin(admin);
});
test("rejects missing configuration and missing credentials", async () => {
  await assert.rejects(authenticate(request(), {}, google()), (error) => error.status === 503);
  await assert.rejects(
    authenticate(new Request("https://example.com"), env, google()),
    (error) => error.status === 401
  );
});
test("rejects tokens for another application and expired tokens", async () => {
  await assert.rejects(
    authenticate(request(), env, google({ aud: "another-client" })),
    (error) => error.status === 401
  );
  await assert.rejects(authenticate(request(), env, google({ expires_in: 0 })), (error) => error.status === 401);
});
test("rejects unverified email and mismatched Google identities", async () => {
  await assert.rejects(
    authenticate(request(), env, google({}, { email_verified: false })),
    (error) => error.status === 401
  );
  await assert.rejects(authenticate(request(), env, google({}, { sub: "999" })), (error) => error.status === 401);
});
test("accepts any of several client IDs (the Web Store version and a development copy)", async () => {
  const both = { ...env, GOOGLE_CLIENT_ID: "dev.apps.googleusercontent.com, store.apps.googleusercontent.com" };
  for (const aud of ["dev.apps.googleusercontent.com", "store.apps.googleusercontent.com"]) {
    const user = await authenticate(request(), both, google({ aud }));
    assert.equal(user.id, "123");
  }
  await assert.rejects(
    authenticate(request(), both, google({ aud: "someone-else.apps.googleusercontent.com" })),
    (error) => error.status === 401
  );
  await assert.rejects(authenticate(request(), { GOOGLE_CLIENT_ID: " , " }, google()), (error) => error.status === 503);
});

test("temporary Google failures do not report that a valid session expired", async () => {
  for (const endpoint of ["tokeninfo", "userinfo"]) {
    for (const status of [429, 500, 503]) {
      await assert.rejects(
        authenticate(request(), env, async (url) =>
          String(url).includes(endpoint) ? new Response("upstream failure", { status }) : google()(url)
        ),
        (error) => error.status === 503 && /temporarily unavailable/.test(error.message)
      );
    }
  }
  await assert.rejects(
    authenticate(request(), env, async () => {
      throw new Error("private network details");
    }),
    (error) => error.status === 503 && !error.message.includes("private")
  );
});

test("malformed Google replies and non-string emails are rejected safely", async () => {
  await assert.rejects(
    authenticate(request(), env, async () => new Response("bad json")),
    (error) => error.status === 503
  );
  await assert.rejects(authenticate(request(), env, google({}, { email: 123 })), (error) => error.status === 401);
});

test("server accepts tokens for the configured account-chooser Web client", async () => {
  const user = await authenticate(
    request(),
    { ...env, GOOGLE_WEB_CLIENT_ID: "web.apps.googleusercontent.com" },
    google({ aud: "web.apps.googleusercontent.com" })
  );
  assert.equal(user.id, "123");
});
