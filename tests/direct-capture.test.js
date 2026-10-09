const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const calendarUrl = require("../src/lib/calendar-url.js");
const script = fs.readFileSync(require.resolve("../src/content/main.js"), "utf8");

async function capture(draft, { direct = true, fail = false, duplicate = false } = {}) {
  const calls = { sent: 0, cards: 0, messages: [] };
  let done;
  const finished = new Promise((resolve) => {
    done = resolve;
  });
  const SnapCal = {
    pendingRequest: { mode: "highlight", fromFrame: true, selectionText: "Event", direct },
    calendarUrl,
    eventParser: { parseEvents: () => [draft] },
    pageEvents: { collectPageEvents: () => ({ jsonLd: [], microdata: [] }) },
    structuredData: {
      eventsFromStructuredData: () => [],
      applyPageEvents: (drafts) => ({ drafts, usedPageData: false }),
    },
    calendarActions: {
      parseText: async () => [draft],
      loadTheme: async () => "system",
      loadDirectPreferences: async () => ({}),
      calendarStatus: async () => ({ preferences: { addMode: "tab" }, connected: false, calendars: [] }),
      withCategories: async (drafts) => drafts,
      findEarlierCopy: async () => (duplicate ? { addedOn: "2026-10-22" } : null),
      sendToCalendar: async (events) => {
        if (fail) throw new Error("Calendar unavailable");
        calls.sent++;
        done();
        return { mode: "tab", events };
      },
    },
    fontFiles: { hasFamily: () => true },
    theme: {},
    progress: {
      showProgress: (message) => {
        calls.messages.push(message);
        done();
        return { close() {} };
      },
    },
    eventPanel: {
      openEventPanel: async () => {
        calls.cards++;
        done();
      },
    },
  };
  vm.runInNewContext(script, { SnapCal, document: {}, console, setTimeout: () => 0 });
  await finished;
  await new Promise(setImmediate);
  return calls;
}

test("direct capture opens Calendar despite optional parser warnings, without a card", async () => {
  const result = await capture({ title: "Meeting", date: "2026-10-22", checks: [{ field: "startTime" }] });
  assert.equal(result.sent, 1);
  assert.equal(result.cards, 0);
});
test("direct capture missing a date shows a message, never a card", async () => {
  const result = await capture({ title: "Meeting", date: "", checks: [] });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 0);
  assert.match(result.messages[0], /valid date/);
});
test("direct Calendar failure never falls back to the edit card", async () => {
  const result = await capture({ title: "Meeting", date: "2026-10-22", checks: [] }, { fail: true });
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /unavailable/);
});
test("review capture still opens the editable card", async () => {
  const result = await capture({ title: "Meeting", date: "2026-10-22", checks: [] }, { direct: false });
  assert.equal(result.cards, 1);
  assert.equal(result.sent, 0);
});
test("Direct duplicate shows a notice without opening Calendar or the edit card", async () => {
  const result = await capture({ title: "Meeting", date: "2026-10-22", checks: [] }, { duplicate: true });
  assert.equal(result.sent, 0);
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /already opened/);
});
test("Direct assumptions appear in a nonblocking notice", async () => {
  const result = await capture({ title: "Meeting", date: "2026-10-22", checks: [{ message: "Check AM or PM" }] });
  assert.equal(result.sent, 1);
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /AM or PM/);
});
