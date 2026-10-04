const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { parseEvent } = require("../src/lib/event-parser.js");

const NOW = new Date(2026, 9, 4, 12, 0);

describe("parseEvent", () => {
  test("parses a typical club flyer", () => {
    const draft = parseEvent("Fall Mixer\nFri, Oct 16 · 7-9pm\nLocation: Willard Straight Hall", NOW);
    assert.deepEqual(
      { ...draft, details: undefined },
      {
        title: "Fall Mixer",
        date: "2026-10-16",
        startTime: "19:00",
        endTime: "21:00",
        allDay: false,
        location: "Willard Straight Hall",
        details: undefined,
      }
    );
  });

  test("defaults to a one-hour event when no end time is given", () => {
    const draft = parseEvent("Thesis talk\ntomorrow at 3:30 PM", NOW);
    assert.equal(draft.startTime, "15:30");
    assert.equal(draft.endTime, "16:30");
  });

  test("makes an all-day event when there is no time", () => {
    const draft = parseEvent("Midterm\nOct 20", NOW);
    assert.equal(draft.allDay, true);
    assert.equal(draft.startTime, "");
  });

  test("skips date-only lines and labels when choosing the title", () => {
    const draft = parseEvent("Friday, October 9\nWhen: 6pm\nEvent: Hack Night", NOW);
    assert.equal(draft.title, "Hack Night");
  });

  test("finds addresses, @ locations, and meeting links", () => {
    assert.equal(parseEvent("Party\n@ Barton Hall\n8pm", NOW).location, "Barton Hall");
    assert.equal(parseEvent("Dinner\n120 Main St Ithaca\n7pm", NOW).location, "120 Main St Ithaca");
    assert.equal(
      parseEvent("Standup 9am\nJoin: https://meet.google.com/abc-defg-hij", NOW).location,
      "https://meet.google.com/abc-defg-hij"
    );
  });

  test("returns blanks instead of guessing when text is empty", () => {
    const draft = parseEvent("", NOW);
    assert.equal(draft.title, "");
    assert.equal(draft.date, "");
    assert.equal(draft.allDay, true);
  });

  test("truncates very long titles", () => {
    const draft = parseEvent("x".repeat(300), NOW);
    assert.equal(draft.title.length, 120);
  });
});
