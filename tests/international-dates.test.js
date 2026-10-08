const { test, describe, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const dateParser = require("../src/lib/date-parser.js");
const parser = require("../src/lib/event-parser.js");

// Dates and times as people outside the US write them.
const NOW = new Date("2026-10-07T12:00:00");
const read = (text) => {
  const [draft] = parser.parseEvents(text, NOW);
  return { date: draft.date, start: draft.startTime, end: draft.endTime, title: draft.title, notes: draft.details };
};

describe("numeric dates", () => {
  afterEach(() => dateParser.setDayFirst(false));

  test("a date that can only be day-first is read that way, whatever the browser's language", () => {
    assert.equal(read("Party 14/10 at 7pm").date, "2026-10-14");
    assert.equal(read("Party 14.10.2026 19:00").date, "2026-10-14");
    assert.equal(read("Trip 16/10 - 18/10").date, "2026-10-16");
    // …and month-first ones too.
    assert.equal(read("Party 10/14 at 7pm").date, "2026-10-14");
    assert.equal(read("Hockey 11.21.26, 7 PM").date, "2026-11-21");
  });

  test("an ambiguous date follows the browser: US month-first, most of the world day-first", () => {
    assert.equal(read("Party 9/11 at 7pm").date, "2027-09-11");
    dateParser.setDayFirst(true);
    assert.equal(read("Party 9/11 at 7pm").date, "2026-11-09");
    assert.equal(read("Trip 9/10 - 11/10").date, "2026-10-09");
  });

  test("dotted dates are day-first when ambiguous, as everywhere they're used", () => {
    assert.equal(read("Party 05.10.2026 19:00").date, "2026-10-05");
  });

  test("impossible dates aren't invented", () => {
    assert.equal(dateParser.findDate("Room 14/15", NOW), null);
  });

  test("the browser's language decides the order", () => {
    assert.equal(dateParser.prefersDayFirst("en-US"), false);
    assert.equal(dateParser.prefersDayFirst("en-GB"), true);
    assert.equal(dateParser.prefersDayFirst("en-AU"), true);
    assert.equal(dateParser.prefersDayFirst("de-DE"), true);
    assert.equal(dateParser.prefersDayFirst("ja-JP"), false);
    assert.equal(dateParser.prefersDayFirst("not a language!"), false);
  });
});

describe("dotted times (7.30pm)", () => {
  test("are read beside am/pm, and the title and notes stay clean", () => {
    assert.deepEqual(read("Party Wednesday 14th October, 7.30pm"), {
      date: "2026-10-14",
      start: "19:30",
      end: "20:30",
      title: "Party",
      notes: "Party Wednesday 14th October, 7.30pm",
    });
    const quiz = read("Quiz 7.30-9.30pm Oct 14");
    assert.deepEqual([quiz.start, quiz.end, quiz.title], ["19:30", "21:30", "Quiz"]);
    const talk = read("Talk 7.30 to 9pm Oct 14");
    assert.deepEqual([talk.start, talk.end, talk.title], ["19:30", "21:00", "Talk"]);
  });

  test("prices and decimals aren't times", () => {
    const tickets = read("Tickets £7.50, Oct 14 at 8pm");
    assert.equal(tickets.start, "20:00");
    assert.equal(tickets.title, "Tickets £7.50");
    assert.equal(dateParser.withColonTimes("Version 2.10 release, 3.5 hours"), "Version 2.10 release, 3.5 hours");
  });
});

describe("syllabus rows written day-first", () => {
  test("dotted and day-first dates and dotted times are read, and kept out of titles", () => {
    const syllabus = require("../src/lib/syllabus.js");
    const items = syllabus.findItems(
      "Psych 101 schedule\n14.10.2026 Midterm exam\n20/10 Essay due 11.59pm\n3.11.2026 Quiz 4",
      new Date("2026-09-01T12:00:00")
    );
    assert.deepEqual(
      items.map((item) => [item.date, item.title]),
      [
        ["2026-10-14", "Midterm exam"],
        ["2026-10-20", "Essay due"],
        ["2026-11-03", "Quiz 4"],
      ]
    );
  });
});
