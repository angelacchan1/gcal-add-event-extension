const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { parse } = require("../src/lib/calendar-import.js");
const { travelEvent } = require("../src/lib/travel.js");
const { createPreferencesStore } = require("../src/lib/calendar-preferences.js");
const { createSettingsStore } = require("../src/lib/settings.js");

test("start-only calendar imports preserve a missing end, including near midnight", () => {
  const { events } = parse(
    "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Late event\r\nDTSTART:20261110T234500Z\r\nEND:VEVENT\r\nEND:VCALENDAR"
  );
  assert.equal(events[0].endTimeUnknown, true);
  assert.equal(events[0].endTime, "");
  assert.equal(events[0].endDate, "2026-11-10");
});

test("imported recurrence exclusions cannot turn into a misleading single travel block", () => {
  assert.equal(
    travelEvent(
      {
        title: "Class",
        date: "2026-11-10",
        startTime: "14:00",
        recurrenceRules: ["RRULE:FREQ=WEEKLY", "EXDATE:20261117T140000Z"],
      },
      30
    ),
    null
  );
});

for (const [name, create, first, second, expected] of [
  [
    "Calendar",
    createPreferencesStore,
    { afterCapture: "open" },
    { liveDuplicates: true },
    { afterCapture: "open", liveDuplicates: true },
  ],
  ["theme", createSettingsStore, { theme: "dark" }, { shareUsage: false }, { theme: "dark", shareUsage: false }],
]) {
  test(`${name} concurrent saves preserve both changes and recover from invalid writes`, async () => {
    let stored = {};
    const store = create({
      get: async (key) => ({ [key]: structuredClone(stored) }),
      set: async (value) => {
        stored = structuredClone(Object.values(value)[0]);
      },
    });
    await Promise.all([store.update(first), store.update(second)]);
    for (const [key, value] of Object.entries(expected)) assert.equal(stored[key], value);
    await assert.rejects(store.update(name === "Calendar" ? { afterCapture: "bad" } : { theme: "bad" }));
    await store.update(first);
    for (const [key, value] of Object.entries(expected)) assert.equal(stored[key], value);
  });
}

test("PDFs above the supported limit stop before reading a partial document and release the worker", async () => {
  let destroyed = 0;
  let read = 0;
  const source = fs.readFileSync(require.resolve("../src/lib/pdf-text.js"), "utf8");
  const context = {
    module: { exports: {} },
    pdfjs: {
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 31,
          getPage: async () => {
            read++;
          },
        }),
        destroy: async () => {
          destroyed++;
        },
      }),
    },
  };
  vm.runInNewContext(
    source.replace(
      /function loadPdfJs\(\) \{[\s\S]*?\n {2}\}/,
      "function loadPdfJs() { return Promise.resolve(pdfjs); }"
    ),
    context
  );
  await assert.rejects(context.module.exports.readPdf(new Blob(["pdf"])), /31 pages.*at most 30/);
  assert.equal(read, 0);
  assert.equal(destroyed, 1);
});
