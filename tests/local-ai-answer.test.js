const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readAnswer } = require("../src/lib/local-ai-answer.js");

const answer = (events, extra = {}) =>
  `<think>\n\n</think>\n\n${JSON.stringify({ summary: "", questions: [], events, ...extra })}`;
const event = (fields) => ({
  title: "Fall Blood Drive",
  date: "2026-10-21",
  startTime: "10:00",
  endTime: "15:00",
  endDate: "2026-10-21",
  allDay: false,
  location: "Memorial Room",
  details: "",
  timeZone: "America/New_York",
  ...fields,
});

test("reads Qwen3's answer after its empty thinking block", () => {
  const { events } = readAnswer(answer([event({})]));
  assert.deepEqual(
    [events[0].title, events[0].date, events[0].startTime, events[0].endTime, events[0].allDay],
    ["Fall Blood Drive", "2026-10-21", "10:00", "15:00", false]
  );
});

test("an unreadable answer is an error the capture can fall back from", () => {
  assert.throws(() => readAnswer('{"events": [ {"title": "cut off'), /wasn't readable/);
});

test("a malformed event is left out and the rest are kept", () => {
  const { events } = readAnswer(
    answer([event({ title: "" }), event({ date: "2026-02-30" }), event({ title: "Kept", date: "2026-10-22" })])
  );
  assert.deepEqual(
    events.map((found) => found.title),
    ["Kept"]
  );
});

test("times in the wrong format count as no time, so the event is all day", () => {
  const { events } = readAnswer(
    answer([event({ startTime: "2026-10-21T10:00:00-05:00", endTime: "2026-10-21T15:00:00-05:00" })])
  );
  assert.deepEqual([events[0].allDay, events[0].startTime, events[0].endTime], [true, "", ""]);
});

test("no start time means all day, even when the model said otherwise", () => {
  const { events } = readAnswer(answer([event({ startTime: "", endTime: "", allDay: false })]));
  assert.equal(events[0].allDay, true);
});

test("an end before the start on the same day ends the next day; an end at the start is dropped", () => {
  const { events } = readAnswer(answer([event({ startTime: "21:00", endTime: "02:00", endDate: "2026-10-21" })]));
  assert.deepEqual([events[0].endDate, events[0].endTime], ["2026-10-22", "02:00"]);
  const earlier = readAnswer(answer([event({ startTime: "21:00", endTime: "02:00", endDate: "2026-10-20" })]));
  assert.deepEqual([earlier.events[0].endDate, earlier.events[0].endTime], ["2026-10-22", "02:00"]);
  const same = readAnswer(answer([event({ startTime: "10:00", endTime: "10:00" })]));
  assert.deepEqual([same.events[0].endDate, same.events[0].endTime], ["2026-10-21", ""]);
});

test("an unknown time zone is cleared, and questions are kept", () => {
  const { events, questions } = readAnswer(
    answer([event({ timeZone: "Mars/Olympus" })], { questions: ["Which Friday?", 4, ""] })
  );
  assert.equal(events[0].timeZone, "");
  assert.deepEqual(questions, ["Which Friday?"]);
});
