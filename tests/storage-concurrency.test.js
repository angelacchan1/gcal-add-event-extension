const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createAnalyticsStore } = require("../src/lib/analytics-store.js");
const { createEventHistory } = require("../src/lib/event-history.js");
const { createRecentCaptures } = require("../src/lib/recent-captures.js");
const { createCategoryMemoryStore } = require("../src/lib/category-memory.js");
const { createFingerprinter } = require("../src/lib/fingerprints.js");

function storage() {
  const data = {};
  return {
    async get(key) {
      const snapshot = structuredClone(data);
      await new Promise((resolve) => setImmediate(resolve));
      return { [key]: snapshot[key] };
    },
    async set(values) {
      await new Promise((resolve) => setImmediate(resolve));
      Object.assign(data, structuredClone(values));
    },
  };
}

test("simultaneous captures retain every analytics record and de-duplicate retries", async () => {
  const store = createAnalyticsStore(storage());
  const records = Array.from({ length: 5 }, (_, i) => ({
    id: `record-${i}`,
    addedOn: "2026-10-20",
    eventDate: "2026-10-22",
    category: "work",
    inputType: "text",
  }));
  await Promise.all(records.map((record) => store.addRecords([record])));
  assert.equal((await store.getRecords()).length, records.length);
  await Promise.all(records.map((record) => store.addRecords([record])));
  assert.equal((await store.getRecords()).length, records.length);
});

test("simultaneous captures retain duplicate warnings and Undo only forgets its event", async () => {
  const area = storage();
  const history = createEventHistory(area, createFingerprinter(area));
  const events = ["Meeting", "Appointment", "Lecture"].map((title) => ({ title, date: "2026-10-22" }));
  await Promise.all(events.map((event) => history.remember(event, "2026-10-20")));
  for (const event of events) assert.ok(await history.find(event));
  await Promise.all([history.forget(events[0]), history.remember(events[2], "2026-10-21")]);
  assert.equal(await history.find(events[0]), null);
  assert.ok(await history.find(events[1]));
});

test("simultaneous captures retain Recent entries", async () => {
  const recent = createRecentCaptures(storage());
  await Promise.all(["Meeting", "Appointment", "Lecture"].map((title) => recent.add({ title, date: "2026-10-22" })));
  assert.equal((await recent.list()).length, 3);
});

test("simultaneous category corrections retain both choices", async () => {
  const area = storage();
  const memory = createCategoryMemoryStore(area, createFingerprinter(area));
  await Promise.all([memory.learn("Coffee", "social"), memory.learn("Lecture", "academic")]);
  assert.equal(await memory.suggest("Coffee"), "social");
  assert.equal(await memory.suggest("Lecture"), "academic");
});

test("concurrent saves retain Undo authorization while another event is removed", async () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const source = fs.readFileSync(require.resolve("../src/background.js"), "utf8");
  const area = storage();
  const context = { chrome: { storage: { local: area } }, UNDO_KEY: "undoableEvents", UNDO_WINDOW_MS: 1800000 };
  vm.createContext(context);
  vm.runInContext(
    source.slice(source.indexOf("let undoWrites ="), source.indexOf("async function handleAddEvents(")),
    context
  );
  await Promise.all([
    context.rememberUndoable([{ id: "first", calendarId: "primary" }], "tester@example.com"),
    context.rememberUndoable([{ id: "second", calendarId: "primary" }], "tester@example.com"),
  ]);
  assert.equal((await area.get("undoableEvents")).undoableEvents.length, 2);
  await Promise.all([
    context.updateUndoable((entries) => entries.filter((entry) => entry.id !== "first")),
    context.rememberUndoable([{ id: "third", calendarId: "primary" }], "tester@example.com"),
  ]);
  assert.deepEqual(
    Array.from((await area.get("undoableEvents")).undoableEvents, (entry) => entry.id),
    ["second", "third"]
  );
});
