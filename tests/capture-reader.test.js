const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const script = fs.readFileSync(require.resolve("../src/lib/calendar-actions.js"), "utf8");

/**
 * Loads the capture steps with a pretend background: Gemini is `available` or not, and answers `plan`
 * (or fails). Settings → Default duration is `duration`.
 * @param {{ available?: boolean, plan?: any, fail?: boolean, duration?: number }} [options]
 */
function load({ available = true, plan = null, fail = false, duration = 60 } = {}) {
  const sent = [];
  const replies = {
    AI_AVAILABLE: { ok: true, available },
    AI_EXTRACT: fail ? { ok: false, error: "Gemini is temporarily unavailable (HTTP 503)." } : { ok: true, plan },
    CALENDAR_STATUS: { ok: true, preferences: {}, connected: false, calendars: [], locale: { duration } },
  };
  const SnapCal = {
    categories: require("../src/lib/categories.js"),
    calendarUrl: require("../src/lib/calendar-url.js"),
    dateParser: require("../src/lib/date-parser.js"),
    eventParser: require("../src/lib/event-parser.js"),
    localePreferences: require("../src/lib/locale-preferences.js"),
  };
  const chrome = {
    runtime: {
      id: "test",
      sendMessage: async (message) => {
        sent.push(message.type);
        return replies[message.type] ?? { ok: true };
      },
    },
  };
  vm.runInNewContext(script, { SnapCal, chrome, console: { warn() {} } });
  return { actions: SnapCal.calendarActions, sent };
}

// Copied into this realm, so deepEqual compares values, not where the arrays were made.
const messages = (event) => Array.from(event.checks, (check) => check.message);
const MEETING = "Team meeting April 22, 2027 at 2 PM";

test("without AI access, nothing is sent and the built-in reader reads the text", async () => {
  const { actions, sent } = load({ available: false });
  const [event] = await actions.parseText(MEETING);
  assert.equal(sent.includes("AI_EXTRACT"), false);
  assert.match(event.title, /Team meeting/);
  assert.equal(event.aiExtracted, undefined);
  assert.deepEqual(messages(event), ["No end time was given, so it's set to 1 hour."]);
});

test("when Gemini fails, the built-in reader reads the text and the card says so", async () => {
  const { actions } = load({ fail: true });
  const [event] = await actions.parseText(MEETING);
  assert.equal(event.date, "2027-04-22");
  assert.ok(messages(event).includes("Gemini wasn't available, so this was read on this computer. Check the details."));
});

test("when Gemini only asks a question, the built-in reader reads the text and repeats the question", async () => {
  const { actions } = load({ plan: { summary: "", questions: ["Which year?"], events: [] } });
  const [event] = await actions.parseText(MEETING);
  assert.equal(event.date, "2027-04-22");
  assert.ok(
    messages(event).includes("Gemini asked: Which year? This was read on this computer instead. Check the details.")
  );
});

test("Gemini's events without a title or date are left out, and a missing end gets the default length", async () => {
  const { actions } = load({
    duration: 45,
    plan: {
      summary: "",
      questions: [],
      events: [
        { title: "Concert", date: "2027-04-02", startTime: "19:45", endTime: "", allDay: false, endTimeUnknown: true },
        { title: "", date: "", startTime: "", endTime: "", allDay: true },
      ],
    },
  });
  const events = await actions.parseText("Concert April 2 2027 7:45pm, and something else");
  assert.equal(events.length, 1);
  assert.equal(events[0].aiExtracted, true);
  assert.equal(events[0].endTime, "20:30");
  assert.equal("endTimeUnknown" in events[0], false);
  assert.deepEqual(messages(events[0]), [
    "Gemini left out 1 without a title or date.",
    "No end time was given, so it's set to 45 minutes.",
  ]);
});

test("Gemini's own end time is kept, with no note", async () => {
  const { actions } = load({
    plan: {
      summary: "",
      questions: [],
      events: [{ title: "Concert", date: "2027-04-02", startTime: "19:45", endTime: "22:00", allDay: false }],
    },
  });
  const [event] = await actions.parseText("Concert April 2 2027 7:45-10pm");
  assert.equal(event.endTime, "22:00");
  assert.deepEqual(messages(event), []);
});

test("text too long for Gemini is read here without asking it", async () => {
  const { actions, sent } = load();
  await actions.parseText(`${MEETING}\n${"x".repeat(20001)}`);
  assert.equal(sent.includes("AI_AVAILABLE"), false);
  assert.equal(sent.includes("AI_EXTRACT"), false);
});
