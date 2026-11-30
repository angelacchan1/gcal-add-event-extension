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
function load({ available = true, plan = null, fail = false, limited = false, duration = 60 } = {}) {
  const sent = [];
  const replies = {
    AI_AVAILABLE: { ok: true, available },
    AI_EXTRACT: limited
      ? { ok: false, error: "Today’s AI request limit has been reached.", code: "ai-limit" }
      : fail
        ? { ok: false, error: "Gemini is temporarily unavailable (HTTP 503)." }
        : { ok: true, plan },
    LOCAL_AI_PREPARE: { ok: true, mode: "off" },
    CALENDAR_STATUS: { ok: true, preferences: {}, connected: false, calendars: [], locale: { duration } },
  };
  const SnapCal = {
    categories: require("../src/lib/categories.js"),
    calendarUrl: require("../src/lib/calendar-url.js"),
    dateParser: require("../src/lib/date-parser.js"),
    eventParser: require("../src/lib/event-parser.js"),
    localePreferences: require("../src/lib/locale-preferences.js"),
    readerVote: require("../src/lib/reader-vote.js"),
    alternatives: require("../src/lib/alternatives.js"),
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

const EVENT = { title: "Concert", date: "2027-04-02", startTime: "19:45", endTime: "22:00", allDay: false };
const PLAN = { summary: "One event", questions: [], events: [EVENT] };
test("Gemini is the extraction source even when a local-only legacy option is supplied", async () => {
  const { actions, sent } = load({ plan: PLAN });
  const [event] = await actions.parseText("Concert April 2 2027 with special guests", { localOnly: true });
  assert.equal(event.aiExtracted, true);
  assert.equal(sent.filter((type) => type === "AI_EXTRACT").length, 1);
});
test("a provider failure never substitutes a locally parsed event", async () => {
  const { actions } = load({ fail: true });
  await assert.rejects(actions.parseText("Team meeting April 22 2027 at 2 PM with the design team"), /503/);
});
test("past the Gemini limit, the event is read on this computer with a note to check it", async () => {
  const { actions, sent } = load({ limited: true });
  const [event] = await actions.parseText("Team meeting April 22 2027 at 2 PM with the design team");
  assert.deepEqual([event.title, event.date, event.startTime], ["Team meeting", "2027-04-22", "14:00"]);
  assert.equal(event.aiExtracted, undefined);
  assert.ok(event.checks.some((check) => /Gemini limit.*read on this computer/.test(check.message)));
  assert.equal(sent.filter((type) => type === "AI_EXTRACT").length, 1);
});
test("Gemini clarification stops extraction instead of guessing locally", async () => {
  const { actions } = load({ plan: { summary: "", questions: ["Which year?"], events: [] } });
  await assert.rejects(actions.parseText("Team meeting April 22 at 2 PM with the design team"), /Which year/);
});
test("short text the built-in reader fully explains skips Gemini", async () => {
  const { actions, sent } = load({ plan: PLAN });
  const [event] = await actions.parseText("Math lecture Oct 25 2027 9-10AM");
  assert.deepEqual(
    [event.title, event.date, event.startTime, event.endTime],
    ["Math lecture", "2027-10-25", "09:00", "10:00"]
  );
  assert.equal(event.aiExtracted, undefined);
  assert.equal(sent.includes("AI_AVAILABLE"), false);
  assert.equal(sent.includes("AI_EXTRACT"), false);
});
test("an incomplete Gemini event cannot be silently dropped", async () => {
  const { actions } = load({ plan: { ...PLAN, events: [EVENT, { title: "", date: "" }] } });
  await assert.rejects(actions.parseText("Concert and another event"), /every title and date/);
});
test("an oversized text source cannot trigger local extraction", async () => {
  const { actions, sent } = load();
  await assert.rejects(actions.parseText("x".repeat(100001)), /100,000/);
  assert.equal(sent.includes("AI_EXTRACT"), false);
});
test("selected image media goes to Gemini without an OCR request", async () => {
  const { actions, sent } = load({ plan: PLAN });
  const media = actions.mediaFromDataUrl("data:image/png;base64,aGVsbG8=");
  const [event] = await actions.parseText("", { media });
  assert.equal(event.title, "Concert");
  assert.equal(sent.includes("OCR_IMAGE"), false);
  assert.equal(sent.includes("AI_EXTRACT"), true);
  assert.throws(() => actions.mediaFromDataUrl("https://example.com/photo.png"), /PNG/);
});

test("confirmed conference opens for review even when side activities need clarification", async () => {
  const conference = {
    title: "Microsoft Ignite",
    date: "2026-11-17",
    endDate: "2026-11-20",
    startTime: "",
    endTime: "",
    allDay: true,
  };
  const { actions } = load({
    plan: {
      summary: "Conference confirmed.",
      events: [conference],
      questions: ["What time is the Gwen Stefani performance?"],
    },
  });
  const result = await actions.readWithGemini("Microsoft Ignite Nov 17–20, 2026. Gwen Stefani performance Wednesday.");
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].title, "Microsoft Ignite");
  assert.equal(result.events[0].endDate, "2026-11-20");
  assert.equal(result.events[0].allDay, true);
  assert.match(result.notice, /aren't included/);
  assert.match(result.events[0].checks[0].message, /Gwen Stefani/);
});

test("semester-size extraction keeps every event beyond the former 20-event limit", async () => {
  const events = Array.from({ length: 150 }, (_, index) => ({ ...EVENT, title: `Class ${index + 1}` }));
  const { actions } = load({ plan: { summary: "Semester", questions: [], events } });
  const found = await actions.parseText("A semester schedule");
  assert.equal(found.length, 150);
  assert.equal(found[149].title, "Class 150");
});
