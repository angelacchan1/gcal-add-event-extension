const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHistoryDetails, STORAGE_KEY } = require("../src/lib/history-details.js");

/** A chrome.storage.local stand-in. */
function memoryStorage() {
  const data = {};
  return {
    data,
    get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: async (items) => Object.assign(data, structuredClone(items)),
  };
}

test("remembers each record's title and whether it was only opened in Calendar", async () => {
  const storage = memoryStorage();
  const details = createHistoryDetails(storage);
  await Promise.all([
    details.remember("a", { title: "Career fair", opened: true }),
    details.remember("b", { title: "Math lecture" }),
  ]);
  assert.deepEqual(await details.all(), {
    a: { title: "Career fair", opened: true },
    b: { title: "Math lecture", opened: false },
  });
  await details.forget("a");
  assert.deepEqual(Object.keys(storage.data[STORAGE_KEY]), ["b"]);
});

test("drops the details of records that no longer exist, so cleared titles don't linger", async () => {
  const details = createHistoryDetails(memoryStorage());
  await details.remember("kept", { title: "Kept" });
  await details.remember("cleared", { title: "Cleared" });
  assert.deepEqual(await details.keepOnly(["kept"]), { kept: { title: "Kept", opened: false } });
  assert.deepEqual(Object.keys(await details.all()), ["kept"]);
});

test("ignores anything that isn't a title or a record ID", async () => {
  const details = createHistoryDetails(memoryStorage());
  await details.remember("", { title: "No ID" });
  await details.remember("x", { title: { not: "text" } });
  assert.deepEqual(await details.all(), { x: { title: "", opened: false } });
});

test("an opened event found in Google Calendar is marked saved", async () => {
  const details = createHistoryDetails(memoryStorage());
  await details.remember("a", { title: "Career fair", opened: true });
  await details.confirm("a");
  await details.confirm("unknown");
  assert.deepEqual(await details.all(), { a: { title: "Career fair", opened: false } });
});
