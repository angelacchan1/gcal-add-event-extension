const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { createSettingsStore } = require("../src/lib/settings.js");

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

describe("settings", () => {
  test("defaults to the system theme", async () => {
    assert.deepEqual(await createSettingsStore(fakeStorage()).get(), { theme: "system", shareUsage: true });
  });

  test("saves a chosen theme", async () => {
    const storage = fakeStorage();
    const store = createSettingsStore(storage);
    assert.deepEqual(await store.update({ theme: "dark" }), { theme: "dark", shareUsage: true });
    assert.deepEqual(await store.get(), { theme: "dark", shareUsage: true });
  });

  test("rejects unknown themes and ignores bad stored data", async () => {
    await assert.rejects(createSettingsStore(fakeStorage()).update({ theme: "neon" }), /Unknown theme/);
    const store = createSettingsStore(fakeStorage({ settings: { theme: "neon", extra: true } }));
    assert.deepEqual(await store.get(), { theme: "system", shareUsage: true });
  });

  test("turns the usage count off and keeps the theme", async () => {
    const store = createSettingsStore(fakeStorage({ settings: { theme: "light" } }));
    assert.deepEqual(await store.update({ shareUsage: false }), { theme: "light", shareUsage: false });
    await assert.rejects(store.update({ shareUsage: /** @type {any} */ ("no") }), /true or false/);
  });
});
