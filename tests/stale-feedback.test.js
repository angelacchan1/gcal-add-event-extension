const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const main = fs.readFileSync(require.resolve("../src/content/main.js"), "utf8");
const panel = fs.readFileSync(require.resolve("../src/content/event-panel.js"), "utf8");

test("a superseded capture cannot display its extraction failure", async () => {
  let reject;
  const messages = [];
  const SnapCal = {
    pendingRequest: { mode: "highlight", fromFrame: true, selectionText: "First event" },
    fontFiles: { hasFamily: () => true },
    theme: {},
    calendarActions: {
      loadTheme: async () => "system",
      calendarStatus: async () => ({}),
      parseText: () => new Promise((_, fail) => (reject = fail)),
    },
    progress: { showProgress: (message) => messages.push(message) },
  };
  vm.runInNewContext(main, { SnapCal, document: {}, console, setTimeout: () => 0 });
  await new Promise(setImmediate);
  SnapCal.runCount++;
  reject(new Error("Old extraction failed"));
  await new Promise(setImmediate);
  assert.deepEqual(messages, []);
});

function conflicts() {
  const start = panel.indexOf("      function updateConflicts() {");
  const end = panel.indexOf("\n\n      /** Marks", start);
  const pending = [];
  let timer;
  const notice = { textContent: "Previous warning", hidden: false };
  const context = {
    oneClick: true,
    calendar: { preferences: { checkConflicts: true } },
    calendarSelect: { value: "primary" },
    conflictNotice: notice,
    conflictRequest: 0,
    conflictTimer: 0,
    CONFLICT_CHECK_DELAY_MS: 450,
    readEvent: () => ({ date: "2026-11-10", allDay: false }),
    findConflicts: () => new Promise((resolve) => pending.push(resolve)),
    window: { setTimeout: (callback) => ((timer = callback), 1) },
    clearTimeout: () => {},
  };
  vm.createContext(context);
  vm.runInContext(panel.slice(start, end), context);
  return { update: context.updateConflicts, fire: () => timer(), pending, notice };
}

test("changing event details immediately hides old conflict warnings and invalidates in-flight checks", async () => {
  const state = conflicts();
  state.update();
  assert.equal(state.notice.hidden, true);
  const first = state.fire();
  state.update();
  state.pending[0]("Conflict for the previous time");
  await first;
  assert.equal(state.notice.hidden, true);
  assert.equal(state.notice.textContent, "");
  const latest = state.fire();
  state.pending[1]("Conflict for the current time");
  await latest;
  assert.equal(state.notice.hidden, false);
  assert.equal(state.notice.textContent, "Conflict for the current time");
});

test("an older duplicate check cannot restore a warning after the title changes", async () => {
  const start = panel.indexOf("      function updateDuplicate() {");
  const end = panel.indexOf("\n\n      // ---------- Checks", start);
  let timer, resolveOld;
  const notice = { textContent: "Old duplicate", hidden: false };
  const context = {
    duplicateRequest: 0,
    duplicateTimer: 0,
    duplicateNotice: notice,
    DUPLICATE_CHECK_DELAY_MS: 450,
    fields: { title: { value: "First event" }, date: { value: "2026-11-10" } },
    calendarSelect: { value: "primary" },
    findEarlierCopy: () => new Promise((resolve) => (resolveOld = resolve)),
    daysAgo: () => "today",
    window: { setTimeout: (callback) => ((timer = callback), 1) },
    clearTimeout: () => {},
  };
  vm.createContext(context);
  vm.runInContext(panel.slice(start, end), context);
  context.updateDuplicate();
  const first = timer();
  context.fields.title.value = "Different event";
  context.updateDuplicate();
  resolveOld({ addedOn: "calendar" });
  await first;
  assert.equal(notice.hidden, true);
  assert.equal(notice.textContent, "");
});
