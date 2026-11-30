const { test } = require("node:test");
const assert = require("node:assert/strict");
const { combine, builtinConfidence } = require("../src/lib/reader-vote.js");
const alternatives = require("../src/lib/alternatives.js");
const { parseEvents } = require("../src/lib/event-parser.js");

const NOW = new Date(2026, 9, 4, 12, 0); // Sunday, October 4, 2026
const builtin = (text) => parseEvents(text, NOW);
/** An event as the on-device AI returns it (the server's extraction schema). */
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
  ...fields,
});
const flags = (event) => (event.checks ?? []).filter((check) => /disagreed/.test(check.message));

test("the AI's name and place win, and an agreed time stands without a flag", () => {
  const text = "HALLOWEEN\nCOSTUME\nPARTY\n· FRI · OCT 30 ·\nDOORS 8PM\nTHE GREEN ROOM";
  const { events, usedAi } = combine(builtin(text), [
    [ai({ title: "Halloween Costume Party", date: "2026-10-30", startTime: "20:00", location: "The Green Room" })],
  ]);
  assert.equal(usedAi, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, "Halloween Costume Party");
  assert.equal(events[0].location, "The Green Room");
  assert.deepEqual([events[0].date, events[0].startTime, events[0].allDay], ["2026-10-30", "20:00", false]);
  assert.deepEqual(flags(events[0]), []);
});

test("a tie on a date or time goes to the built-in reader, flagged with both readings", () => {
  const text = "Reminder: study abroad applications are due Sunday, November 1 by 5:00 PM.";
  const { events } = combine(builtin(text), [
    [ai({ title: "Study abroad applications due", date: "2027-11-01", startTime: "17:00" })],
  ]);
  assert.equal(events[0].title, "Study abroad applications due");
  assert.equal(events[0].date, "2026-11-01");
  assert.deepEqual(
    flags(events[0]).map((check) => check.message),
    ["Readers disagreed on the date: Nov 1, 2026 or Nov 1, 2027. Check it."]
  );
});

test("an AI's time stands when the built-in reader found none", () => {
  const { events } = combine(builtin("yo we're doing maya's bday dinner at Lucali sat the 24th, like 8ish??"), [
    [ai({ title: "Maya's birthday dinner", date: "2026-10-24", startTime: "20:00", location: "Lucali" })],
  ]);
  assert.deepEqual([events[0].startTime, events[0].allDay, events[0].location], ["20:00", false, "Lucali"]);
  assert.deepEqual(flags(events[0]), []);
});

test("an end the built-in reader only assumed doesn't outvote the AI's missing end", () => {
  const text = "Guest lecture — Monday, October 19 at 4:30 PM, Physical Sciences Building 120.";
  assert.equal(builtin(text)[0].durationAssumed, true);
  const { events } = combine(builtin(text), [[ai({ title: "Guest lecture", date: "2026-10-19", startTime: "16:30" })]]);
  // Left empty, so the card's labeled one-hour default fills it (calendarUrl.withDefaultEnd).
  assert.equal(events[0].endTime, "");
  assert.deepEqual(flags(events[0]), []);
});

test("without any AI event, the built-in reader's events come back unchanged", () => {
  const found = builtin("Team lunch this Friday at 12:30 at Sweetgreen");
  const result = combine(found, [[], []]);
  assert.equal(result.usedAi, false);
  assert.equal(result.events, found);
});

test("an AI that calls an event all day outvotes another AI's guessed time, with the built-in reader silent", () => {
  const text = "Nov 17-20, 2026\nSan Francisco, Moscone Center\nMicrosoft Ignite";
  const reading = { title: "Microsoft Ignite", date: "2026-11-17", endDate: "2026-11-20" };
  const { events } = combine(builtin(text), [
    [ai({ ...reading, startTime: "14:00", endTime: "23:30" })],
    [ai({ ...reading, allDay: true })],
  ]);
  assert.deepEqual([events[0].allDay, events[0].startTime, events[0].endDate], [true, "", "2026-11-20"]);
});

test("two models that agree outvote the built-in reader", () => {
  const text = "Saturday, October 31 · 7 - 11pm EDT\nBrooklyn Bowl";
  const reading = { title: "Halloween Funk Night", date: "2026-10-31", location: "Brooklyn Bowl" };
  const found = [{ ...builtin(text)[0], startTime: "18:00", endTime: "22:00" }];
  const { events } = combine(found, [
    [ai({ ...reading, startTime: "19:00", endTime: "23:00" })],
    [ai({ ...reading, startTime: "19:00", endTime: "23:00" })],
  ]);
  assert.deepEqual([events[0].startTime, events[0].endTime], ["19:00", "23:00"]);
  assert.match(flags(events[0])[0].message, /start time: 7:00 PM or 6:00 PM/);
});

test("the AI decides which events there are: the built-in reader's other dates are left out", () => {
  const text =
    "The client kickoff is moving to Wednesday, October 14 from 2:30 to 4pm. The original Oct 7 slot is cancelled.";
  const { events } = combine(builtin(text), [
    [ai({ title: "Client kickoff", date: "2026-10-14", startTime: "14:30", endTime: "16:00" })],
  ]);
  assert.deepEqual(
    events.map((event) => event.date),
    ["2026-10-14"]
  );
});

test("an event one model missed counts when another model and the built-in reader both found it", () => {
  const text = "Prelim 1: Oct 13, 7:30-9:00pm\nFall break Oct 10-13 (no class)";
  const prelim = ai({ title: "Prelim 1", date: "2026-10-13", startTime: "19:30", endTime: "21:00" });
  const fallBreak = ai({ title: "Fall break", date: "2026-10-10", endDate: "2026-10-13", allDay: true });
  const { events } = combine(builtin(text), [[prelim, fallBreak], [prelim]]);
  assert.deepEqual(events.map((event) => event.title).sort(), ["Fall break", "Prelim 1"]);
  // Found by one reader only, it stays out.
  const alone = combine([], [[prelim, fallBreak], [prelim]]);
  assert.deepEqual(
    alone.events.map((event) => event.title),
    ["Prelim 1"]
  );
});

test("readings that would end before the start take the built-in reader's times together", () => {
  const text = "Moonlight Night Market — Saturday Oct 17, 9pm–2am at Pier 17.";
  const { events } = combine(builtin(text), [
    [ai({ title: "Moonlight Night Market", date: "2026-10-17", startTime: "21:00", endTime: "02:00" })],
  ]);
  assert.deepEqual([events[0].startTime, events[0].endTime, events[0].endDate], ["21:00", "02:00", "2026-10-18"]);
});

test("a repeat the built-in reader found is kept, since the AI can't say an event repeats", () => {
  const found = builtin("Yoga every Tuesday at 6pm in the Rec Center");
  assert.ok(found[0].repeat);
  const { events } = combine(found, [
    [ai({ title: "Yoga", date: found[0].date, startTime: "18:00", location: "Rec Center" })],
  ]);
  assert.deepEqual(events[0].repeat, found[0].repeat);
});

test("the built-in reader is sure of short text it fully explains, so the AI isn't needed", () => {
  const sure = (text) => builtinConfidence(text, builtin(text), { alternatives, now: NOW });
  for (const text of [
    "math lecture monday 9-10AM",
    "Dentist tomorrow at 3pm",
    // Several lines, a place it found, a date with no time, filler words.
    "#GaeP\nNov 28 2026 at 8:16 PM",
    "Study group\nThursday 7pm\nOlin Library",
    "Concert April 2 2027",
    "Reminder: office hours are Friday 3-4pm",
  ])
    assert.deepEqual(sure(text), { sure: true, reasons: [] }, text);
});

test("the built-in reader escalates to the AI with its reasons", () => {
  const reasons = (text) => builtinConfidence(text, builtin(text), { alternatives, now: NOW }).reasons;
  assert.deepEqual(reasons("team sync dec 4 2-3pm in room 201"), ["leftover"]);
  assert.deepEqual(reasons("Meeting Monday or Tuesday 3pm"), ["conflict", "title"]);
  assert.deepEqual(reasons("yo we're doing maya's bday dinner at Lucali on Oct 24 2027, 8pm"), ["title", "place"]);
  assert.deepEqual(reasons("math lecture"), ["date"]);
  assert.deepEqual(reasons("Party Feb 30 2027 8pm"), ["date"]);
  assert.deepEqual(reasons("Lunch Monday noon\nDinner Tuesday 7pm"), ["size"]);
  assert.deepEqual(reasons("x".repeat(301)), ["size"]);
  // Without the alternatives module it can't rule out a competing date, so it never keeps its reading.
  assert.deepEqual(
    builtinConfidence("Dentist tomorrow at 3pm", builtin("Dentist tomorrow at 3pm"), { now: NOW }).reasons,
    ["conflict"]
  );
});
