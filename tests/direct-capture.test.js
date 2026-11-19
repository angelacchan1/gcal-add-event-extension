const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const calendarUrl = require("../src/lib/calendar-url.js");
const { looksLikeEvent } = require("../src/lib/event-parser.js");
const script = fs.readFileSync(require.resolve("../src/content/main.js"), "utf8");

/**
 * Runs a capture on a pretend page with Settings → After a capture set to `after`.
 * @param {object} draft what the parser finds
 * @param {{ after?: "card"|"open"|"save", connected?: boolean, fail?: boolean, duplicate?: boolean,
 *   travel?: { autoOn: boolean, minutes: number }, direct?: boolean }} [options]
 *   `direct`: right-click → "… straight to Google Calendar"
 */
async function capture(
  draft,
  {
    after = "open",
    connected = false,
    fail = false,
    duplicate = false,
    travel = { autoOn: false, minutes: 15 },
    direct = false,
  } = {}
) {
  const calls = { sent: 0, cards: 0, messages: [], toasts: [], options: null, events: null };
  let done;
  const finished = new Promise((resolve) => {
    done = resolve;
  });
  const SnapCal = {
    pendingRequest: { mode: "highlight", fromFrame: true, selectionText: "Event", direct },
    calendarUrl,
    travel: { looksOffCampus: (location) => /street|avenue|\d+ /i.test(location) },
    eventParser: { parseEvents: () => [draft], looksLikeEvent },
    pageEvents: { collectPageEvents: () => ({ jsonLd: [], microdata: [] }) },
    structuredData: {
      eventsFromStructuredData: () => [],
      applyPageEvents: (drafts) => ({ drafts, usedPageData: false }),
    },
    calendarActions: {
      parseText: async () => [draft],
      loadTheme: async () => "system",
      calendarStatus: async () => ({
        preferences: {
          addMode: connected ? "direct" : "tab",
          afterCapture: after,
          calendarId: "team",
          colorId: "5",
          travel,
        },
        connected,
        email: connected ? "me@example.com" : "",
        calendars: [],
      }),
      withCategories: async (drafts) => drafts,
      findEarlierCopy: async () => (duplicate ? { addedOn: "2026-10-22" } : null),
      sendToCalendar: async (events, _source, options) => {
        if (fail) throw new Error("Calendar unavailable");
        calls.sent++;
        calls.options = options;
        calls.events = events;
        if (!options?.saveOnly) done();
        return options?.saveOnly ? { mode: "direct", created: [], events } : { mode: "tab", events };
      },
      undoAdd: async () => {},
    },
    cardWidgets: {
      showAddedToast: (message) => {
        calls.toasts.push(message);
        done();
        return { setMessage() {} };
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

const meeting = { title: "Meeting", date: "2026-10-22", checks: [] };

test("Show the card (the default) opens the editable card", async () => {
  const result = await capture(meeting, { after: "card" });
  assert.equal(result.cards, 1);
  assert.equal(result.sent, 0);
});
test("Open Google Calendar opens a Calendar tab despite optional parser warnings, without a card", async () => {
  const result = await capture({ ...meeting, checks: [{ field: "startTime" }] });
  assert.equal(result.sent, 1);
  assert.equal(result.cards, 0);
  assert.equal(result.options.openOnly, true);
});
test("skipping the card without a date shows a message, never a card", async () => {
  const result = await capture({ ...meeting, date: "" });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 0);
  assert.match(result.messages[0], /valid date/);
});
test("skipping the card for text with no sign of an event says no event was found", async () => {
  const result = await capture({
    title: "Hello the grass is green",
    date: "",
    startTime: "",
    repeat: null,
    checks: [],
  });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 0);
  assert.match(result.messages[0], /No event found/);
});
test("a Calendar failure never falls back to the edit card", async () => {
  const result = await capture(meeting, { fail: true });
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /unavailable/);
});
test("Open Google Calendar on a duplicate shows a notice without opening Calendar or the card", async () => {
  const result = await capture(meeting, { duplicate: true });
  assert.equal(result.sent, 0);
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /already opened/);
});
test("assumptions made without the card appear in a nonblocking notice", async () => {
  const result = await capture({ ...meeting, checks: [{ message: "Check AM or PM" }] });
  assert.equal(result.sent, 1);
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /AM or PM/);
});

test("Save straight away saves to the chosen calendar with Undo, without a card", async () => {
  const result = await capture(meeting, { after: "save", connected: true });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 1);
  assert.equal(result.options.saveOnly, true);
  assert.equal(result.options.calendarId, "team");
  assert.equal(result.options.colorId, "5");
  assert.equal(result.options.expectedEmail, "me@example.com");
  assert.match(result.toasts[0], /Added to Google Calendar/);
});
test("Save straight away adds the travel block the card would, for a timed event at an address", async () => {
  const atAddress = { ...meeting, startTime: "14:00", location: "120 Main Street" };
  const on = await capture(atAddress, { after: "save", connected: true, travel: { autoOn: true, minutes: 20 } });
  assert.equal(on.events[0].travelMinutes, 20);
  const off = await capture(atAddress, { after: "save", connected: true, travel: { autoOn: false, minutes: 20 } });
  assert.equal(off.events[0].travelMinutes, 0);
  const allDay = await capture(
    { ...meeting, location: "120 Main Street" },
    {
      after: "save",
      connected: true,
      travel: { autoOn: true, minutes: 20 },
    }
  );
  assert.equal(allDay.events[0].travelMinutes, 0);
});
test("Save straight away while Google Calendar isn't connected shows the card instead", async () => {
  const result = await capture(meeting, { after: "save", connected: false });
  assert.equal(result.cards, 1);
  assert.equal(result.sent, 0);
});
test("Save straight away on a duplicate asks before adding a second copy", async () => {
  const result = await capture(meeting, { after: "save", connected: true, duplicate: true });
  assert.equal(result.sent, 0);
  assert.equal(result.cards, 0);
  assert.match(result.messages[0], /already added/);
});

test("straight to Google Calendar saves with Undo when Calendar is connected, even when Settings shows the card", async () => {
  const result = await capture(meeting, { after: "card", connected: true, direct: true });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 1);
  assert.equal(result.options.saveOnly, true);
  assert.match(result.toasts[0], /Added to Google Calendar/);
});
test("straight to Google Calendar opens a filled-in Calendar tab when Calendar isn't connected", async () => {
  const result = await capture(meeting, { after: "card", connected: false, direct: true });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 1);
  assert.equal(result.options.openOnly, true);
});
test("straight to Google Calendar without a date says to use the card instead", async () => {
  const result = await capture({ ...meeting, date: "" }, { after: "card", direct: true });
  assert.equal(result.cards, 0);
  assert.equal(result.sent, 0);
  assert.match(result.messages[0], /without “straight”/);
});

test("straight-to-Calendar uses a labeled one-hour default for a missing extracted end", async () => {
  const result = await capture({ ...meeting, aiExtracted: true, startTime: "12:00", endTime: "" }, { direct: true });
  assert.equal(result.sent, 1);
  assert.equal(result.cards, 0);
  assert.equal(result.events[0].endTime, "13:00");
  assert.match(result.events[0].checks[0].message, /one-hour default/);
});
