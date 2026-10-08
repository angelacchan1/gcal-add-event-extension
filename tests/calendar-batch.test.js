const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");

const source = fs.readFileSync(require.resolve("../src/background.js"), "utf8");
const handler = source.slice(
  source.indexOf("async function handleAddEvents("),
  source.indexOf("async function handleUndoAdd(")
);

async function failedBatch(cleanupFails) {
  const attempted = [];
  const deleted = [];
  const context = {
    crypto: { randomUUID },
    MAX_EVENTS_PER_ADD: 150,
    TRAVEL_COLOR_ID: "8",
    calendarPrefs: { get: async () => ({ calendarId: "primary", colorId: "", reminders: {} }) },
    timeZones: { browserTimeZone: () => "UTC" },
    calendarPreferences: { COLOR_IDS: [""] },
    reminders: { remindersFor: () => null },
    googleCalendar: { eventResource: (event) => ({ summary: event.title }) },
    calendarAccess: { withToken: (run) => run("token") },
    calendarClient: {
      insertEvent: async (_token, calendarId, resource) => {
        attempted.push(resource.id);
        if (attempted.length === 2) throw new Error("Response timed out");
        return { id: resource.id, calendarId };
      },
      deleteEvent: async (_token, _calendarId, id) => {
        deleted.push(id);
        if (cleanupFails) throw new Error("Offline");
      },
    },
    rememberUndoable: async () => {},
    logAdded: async () => assert.fail("Failed batches must not log success"),
  };
  vm.createContext(context);
  vm.runInContext(handler, context);
  await assert.rejects(context.handleAddEvents({ events: [{ title: "First" }, { title: "Second" }] }), {
    code: cleanupFails ? "partial" : "batch",
  });
  assert.deepEqual(deleted, attempted);
  assert.equal(new Set(attempted).size, 2);
  assert.ok(attempted.every((id) => /^[0-9a-f]{32}$/.test(id)));
}

test("failed batches clean up successful and uncertain inserts", () => failedBatch(false));
test("unconfirmed cleanup warns about partial saves instead of falling back", () => failedBatch(true));
