const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/google-auth.js"), "utf8");
const KEY = "googleDashboardSession";
const user = { id: "account-a", name: "A", role: "user" };
function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture(fetch) {
  const data = { [KEY]: { token: "token-a", user } };
  const local = {};
  const listeners = [];
  const removedTokens = [];
  const storage = (values, area) => ({
    get: async (key) => ({ [key]: values[key] }),
    set: async (items) => {
      Object.assign(values, items);
      listeners.forEach((fn) =>
        fn(Object.fromEntries(Object.entries(items).map(([key, value]) => [key, { newValue: value }])), area)
      );
    },
    remove: async (key) => {
      delete values[key];
      listeners.forEach((fn) => fn({ [key]: {} }, area));
    },
  });
  const chrome = {
    runtime: { getManifest: () => ({ oauth2: { client_id: "test.apps.googleusercontent.com" } }) },
    storage: {
      session: storage(data, "session"),
      local: storage(local, "local"),
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
    identity: {
      getAuthToken: async () => ({ token: "token-a" }),
      removeCachedAuthToken: async ({ token }) => removedTokens.push(token),
    },
  };
  function client() {
    const context = {
      URL,
      AbortSignal,
      crypto,
      fetch,
      chrome,
      SnapCal: { authConfig: { SERVER: "https://auth.example" } },
    };
    vm.runInNewContext(source, context);
    return context.SnapCal.googleAuth;
  }
  return { client, chrome, data, local, removedTokens };
}

test("delayed verification cannot restore a session after another tab signs out", async () => {
  const started = deferred();
  const response = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const verifying = f.client().verify();
  await started.promise;
  await f.client().signOut();
  response.resolve(Response.json(user));
  assert.equal(await verifying, null);
  assert.equal(f.data[KEY], undefined);
});

test("successful verification does not rewrite session storage", async () => {
  const f = fixture(async () => Response.json(user));
  const original = f.data[KEY];
  assert.equal((await f.client().verify()).id, user.id);
  assert.equal(f.data[KEY], original);
});

test("sign-out cancels an in-flight interactive sign-in", async () => {
  const started = deferred();
  const response = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const auth = f.client();
  const signingIn = auth.signIn();
  const rejected = assert.rejects(signingIn, /cancelled by sign-out/);
  await started.promise;
  await auth.signOut();
  response.resolve(Response.json(user));
  await rejected;
  assert.equal(f.data[KEY], undefined);
});

test("an old 401 response does not remove a newer session", async () => {
  const started = deferred();
  const response = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const pending = f.client().api("/v1/me/events");
  const rejected = assert.rejects(pending, /expired/);
  await started.promise;
  await f.chrome.storage.session.set({ [KEY]: { token: "token-b", user: { id: "account-b" } } });
  response.resolve(Response.json({ error: "expired" }, { status: 401 }));
  await rejected;
  assert.equal(f.data[KEY].token, "token-b");
  assert.deepEqual(f.removedTokens, []);
});

test("expired sessions remove the cached Google token", async () => {
  const f = fixture(async () => Response.json({ error: "expired" }, { status: 401 }));
  await assert.rejects(f.client().api("/v1/me/events"), /expired/);
  assert.equal(f.data[KEY], undefined);
  assert.deepEqual(f.removedTokens, ["token-a"]);
});

test("event refresh notification happens only after the server confirms a write", async () => {
  const response = deferred();
  const started = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const auth = f.client();
  const writing = auth.api("/v1/me/events", { method: "POST" });
  await started.promise;
  assert.equal(f.local[auth.EVENTS_UPDATED_KEY], undefined);
  response.resolve(new Response(null, { status: 204 }));
  await writing;
  assert.equal(f.local[auth.EVENTS_UPDATED_KEY].accountId, user.id);
  assert.ok(f.local[auth.EVENTS_UPDATED_KEY].revision);
});

test("failed event writes do not notify dashboards to refresh", async () => {
  const f = fixture(async () => Response.json({ error: "offline" }, { status: 503 }));
  const auth = f.client();
  await assert.rejects(auth.api("/v1/me/events", { method: "POST" }), /offline/);
  assert.equal(f.local[auth.EVENTS_UPDATED_KEY], undefined);
});

test("sign-in problems are explained in words a person can act on", async () => {
  const cases = [
    ["This API is not supported on Microsoft Edge.", /needs Google Chrome/],
    ["The user turned off browser signin", /Turn on Chrome sign-in/],
    ["The user did not approve access.", /cancelled/],
    ["Something else went wrong", /Something else went wrong/],
  ];
  for (const [message, expected] of cases) {
    const f = fixture(async () => Response.json(user));
    f.chrome.identity.getAuthToken = async () => {
      throw new Error(message);
    };
    await assert.rejects(f.client().signIn(), expected);
  }
});
