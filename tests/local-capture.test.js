const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const script = fs.readFileSync(require.resolve("../src/lib/calendar-actions.js"), "utf8");

/**
 * Loads the capture steps for an account without Gemini, with a pretend background and hidden page:
 * Settings → On-device AI is `mode`, and the models answer `plans` (or the page fails with `error`).
 * @param {{ mode?: string, plans?: any[], error?: string, notReady?: boolean, ocrText?: string }} [options]
 *   `notReady`: the hidden page has nothing downloaded to read with yet
 */
function load({ mode = "off", plans = [], error = "", notReady = false, ocrText = "" } = {}) {
  const sent = [];
  const replies = {
    AI_AVAILABLE: { ok: true, available: false },
    LOCAL_AI_MODE: { ok: true, mode },
    LOCAL_AI_PREPARE: { ok: true, mode, input: { mode: "extract", today: "2026-10-04" }, route: null },
    LOCAL_AI_EXTRACT: error ? { ok: false, error } : { ok: true, plans, notReady },
    OCR_IMAGE: { ok: true, text: ocrText, confidence: 90, headline: "" },
    CALENDAR_STATUS: { ok: true, preferences: {}, connected: false, calendars: [], locale: { duration: 60 } },
  };
  const SnapCal = {
    categories: require("../src/lib/categories.js"),
    calendarUrl: require("../src/lib/calendar-url.js"),
    dateParser: require("../src/lib/date-parser.js"),
    eventParser: require("../src/lib/event-parser.js"),
    localePreferences: require("../src/lib/locale-preferences.js"),
    localAiModels: require("../src/lib/local-ai-models.js"),
    readerVote: require("../src/lib/reader-vote.js"),
    alternatives: require("../src/lib/alternatives.js"),
  };
  const chrome = {
    runtime: {
      id: "test",
      sendMessage: async (message) => {
        sent.push(message);
        return replies[message.type] ?? { ok: true };
      },
    },
  };
  vm.runInNewContext(script, { SnapCal, chrome, console: { warn() {} } });
  return { actions: SnapCal.calendarActions, types: () => sent.map((message) => message.type), sent };
}

const ai = (fields) => ({
  title: "",
  date: "",
  startTime: "",
  endTime: "",
  endDate: "",
  allDay: false,
  location: "",
  details: "",
  timeZone: "America/New_York",
  checks: [],
  ...fields,
});
// Explicit years: the built-in reader reads dates relative to today.
const TEXT = "yo we're doing maya's bday dinner at Lucali on Oct 24 2027, 8pm";

test("without Gemini or the on-device AI, the built-in reader reads on this computer and nothing is sent", async () => {
  const { actions, types } = load();
  const [event] = await actions.parseText(TEXT);
  assert.equal(event.date, "2027-10-24");
  assert.equal(event.aiExtracted, undefined);
  assert.equal(types().includes("AI_EXTRACT"), false);
  assert.equal(types().includes("LOCAL_AI_EXTRACT"), false);
});

test("with the on-device AI on, its name and place are checked against the built-in reader's date and time", async () => {
  const reading = ai({ title: "Maya's birthday dinner", date: "2027-10-24", startTime: "20:00", location: "Lucali" });
  const { actions, sent } = load({ mode: "standard", plans: [{ events: [reading], questions: [] }] });
  const [event] = await actions.parseText(TEXT);
  assert.deepEqual(
    [event.title, event.location, event.date, event.startTime, event.aiExtracted],
    ["Maya's birthday dinner", "Lucali", "2027-10-24", "20:00", true]
  );
  // The source was only given to the hidden page on this computer.
  const extract = sent.find((message) => message.type === "LOCAL_AI_EXTRACT");
  assert.equal(extract.target, "offscreen");
  assert.equal(extract.text, TEXT);
  assert.equal(extract.mode, "standard");
});

test("an AI date the built-in reader disagrees with is flagged on the card", async () => {
  const reading = ai({ title: "Maya's birthday dinner", date: "2028-10-24", startTime: "20:00" });
  const { actions } = load({ mode: "standard", plans: [{ events: [reading], questions: [] }] });
  const [event] = await actions.parseText(TEXT);
  assert.equal(event.date, "2027-10-24");
  assert.ok(event.checks.some((check) => /disagreed on the date/.test(check.message)));
});

test("a missing AI end gets the labeled one-hour default", async () => {
  const reading = ai({ title: "Guest lecture", date: "2027-10-19", startTime: "16:30" });
  const { actions } = load({ mode: "standard", plans: [{ events: [reading], questions: [] }] });
  const [event] = await actions.parseText("Guest lecture Tuesday, October 19, 2027 at 4:30 PM in Hall B");
  assert.equal(event.endTime, "17:30");
  assert.ok(event.checks.some((check) => /one-hour default/.test(check.message)));
});

test("when the on-device AI fails, the built-in reader's result is shown with a note", async () => {
  const { actions } = load({ mode: "standard", error: "The on-device AI isn't downloaded. Download it in Settings." });
  const [event] = await actions.parseText(TEXT);
  assert.equal(event.date, "2027-10-24");
  assert.ok(event.checks.some((check) => /isn't downloaded.*built-in reader read this instead/.test(check.message)));
});

test("while the on-device AI is still downloading, the built-in reader reads without a note", async () => {
  const { actions } = load({ mode: "standard", notReady: true });
  const [event] = await actions.parseText(TEXT);
  assert.equal(event.date, "2027-10-24");
  assert.equal(event.aiExtracted, undefined);
  assert.equal(
    event.checks.some((check) => check.field === "source"),
    false
  );
});

test("when the on-device AI only asks a question, the built-in reader's result is shown with it", async () => {
  const { actions } = load({ mode: "standard", plans: [{ events: [], questions: ["Which Friday is meant?"] }] });
  const [event] = await actions.parseText(TEXT);
  assert.equal(event.date, "2027-10-24");
  assert.ok(event.checks.some((check) => /asked: Which Friday is meant\?/.test(check.message)));
});

test("text too long for the on-device AI is read by the built-in reader alone, with a note", async () => {
  const { actions, types } = load({ mode: "standard" });
  const [event] = await actions.parseText(`${TEXT}\n${"More details. ".repeat(1000)}`);
  assert.equal(event.date, "2027-10-24");
  assert.equal(types().includes("LOCAL_AI_EXTRACT"), false);
  assert.ok(event.checks.some((check) => /too long for the on-device AI/.test(check.message)));
});

test("a selected image is read with OCR on this computer, not sent to Gemini", async () => {
  const { actions, types } = load({ ocrText: TEXT });
  const media = actions.mediaFromDataUrl("data:image/png;base64,aGVsbG8=");
  const [event] = await actions.parseText("Extract the event details from this selected image only.", { media });
  assert.equal(event.date, "2027-10-24");
  assert.equal(types().includes("OCR_IMAGE"), true);
  assert.equal(types().includes("AI_EXTRACT"), false);
});

test("a PDF without Gemini asks for its text instead", async () => {
  const { actions } = load();
  await assert.rejects(
    actions.parseText("", { media: { mimeType: "application/pdf", data: "aGVsbG8=" } }),
    /paste it instead/
  );
});

test("short text the built-in reader fully explains skips the on-device AI", async () => {
  const reading = ai({ title: "math lecture monday 9-10AM", date: "2027-10-24", startTime: "09:00" });
  const { actions, types } = load({ mode: "standard", plans: [{ events: [reading], questions: [] }] });
  const [event] = await actions.parseText("Math lecture Oct 25 2027 9-10AM");
  assert.deepEqual(
    [event.title, event.date, event.startTime, event.endTime],
    ["Math lecture", "2027-10-25", "09:00", "10:00"]
  );
  assert.equal(event.aiExtracted, undefined);
  assert.equal(types().includes("LOCAL_AI_EXTRACT"), false);
});
