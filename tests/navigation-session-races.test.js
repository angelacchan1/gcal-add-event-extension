const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../src/ui/app-nav.js"), "utf8");

test("a delayed remembered-account read never recreates credentials after sign-out", async () => {
  let release;
  let writes = 0;
  const context = {
    SESSION_KEY: "googleDashboardSession",
    Date,
    chrome: {
      storage: {
        session: {
          get: async () => ({}),
          set: async () => {
            writes++;
          },
        },
        local: {
          get: () =>
            new Promise((resolve) => {
              release = () =>
                resolve({
                  rememberedGoogleSession: { authMethod: "app", expiresAt: Date.now() + 60000, user: { id: "old" } },
                });
            }),
        },
      },
    },
  };
  context.global = context;
  vm.createContext(context);
  vm.runInContext(
    source.slice(source.indexOf("  async function readSession() {"), source.indexOf("\n  let isAdmin")),
    context
  );
  const pending = context.readSession();
  await new Promise(setImmediate);
  // Sign-out removes credentials while the old storage read is still in flight.
  release();
  await pending;
  assert.equal(writes, 0);
});

test("an old account render cannot overwrite a completed signed-out render", async () => {
  let release;
  let reads = 0;
  const rendered = [];
  const context = {
    readSession: () =>
      ++reads === 1
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve(null),
    rememberAccount: () => {},
    showAdminLink: () => {},
    highlight: () => {},
    renderAccount: (_, user) => rendered.push(user),
    isAdmin: false,
  };
  vm.createContext(context);
  vm.runInContext(
    source.slice(
      source.indexOf("  let accountSyncRevision = 0;"),
      source.indexOf("\n  // ---------- Start ----------")
    ),
    context
  );
  const old = context.syncAccount({});
  await context.syncAccount({});
  release({ user: { id: "old", role: "admin" } });
  await old;
  assert.deepEqual(rendered, [null]);
  assert.equal(context.isAdmin, false);
});
