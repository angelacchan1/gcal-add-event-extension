const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  findDate,
  findDateRange,
  findDateTimeSpan,
  findTimeRange,
  formatIsoDate,
  addMinutes,
  addDays,
  daysBetween,
  minutesBetween,
  shiftDateTime,
} = require("../src/lib/date-parser.js");

// Sunday, October 4, 2026 — a fixed "today" so tests never depend on the clock.
const NOW = new Date(2026, 9, 4, 12, 0);
const dateOf = (text) => {
  const date = findDate(text, NOW);
  return date ? formatIsoDate(date) : null;
};

describe("findDate", () => {
  test("reads month-first dates", () => {
    assert.equal(dateOf("Fri, Oct 16 · 7pm"), "2026-10-16");
    assert.equal(dateOf("November 3rd, 2027"), "2027-11-03");
    assert.equal(dateOf("Sept. 30"), "2027-09-30"); // already passed this year
  });

  test("reads day-first dates", () => {
    assert.equal(dateOf("16 October 2026"), "2026-10-16");
    assert.equal(dateOf("the 21st of Dec"), "2026-12-21");
  });

  test("reads numeric and ISO dates", () => {
    assert.equal(dateOf("10/22 at noon"), "2026-10-22");
    assert.equal(dateOf("Due 1/5/27"), "2027-01-05");
    assert.equal(dateOf("2026-11-01"), "2026-11-01");
  });

  test("reads relative dates", () => {
    assert.equal(dateOf("Tonight at 8"), "2026-10-04");
    assert.equal(dateOf("tomorrow 3pm"), "2026-10-05");
    assert.equal(dateOf("Join us Friday"), "2026-10-09");
    assert.equal(dateOf("next Sunday"), "2026-10-11");
  });

  test("ignores words that merely start like a month or weekday", () => {
    assert.equal(dateOf("Please decide 12 options"), null);
    assert.equal(dateOf("A monthly mixer"), null);
  });

  test("rejects impossible dates", () => {
    assert.equal(dateOf("Feb 31"), null);
  });
});

describe("findTimeRange", () => {
  test("reads 12-hour ranges", () => {
    assert.deepEqual(findTimeRange("7-9pm"), { start: "19:00", end: "21:00" });
    assert.deepEqual(findTimeRange("7:30 PM – 9:15 PM"), { start: "19:30", end: "21:15" });
    assert.deepEqual(findTimeRange("10am to 2pm"), { start: "10:00", end: "14:00" });
  });

  test("infers the start's am/pm when only the end has one", () => {
    assert.deepEqual(findTimeRange("11-1pm"), { start: "11:00", end: "13:00" });
  });

  test("reads 24-hour ranges", () => {
    assert.deepEqual(findTimeRange("18:00-20:30"), { start: "18:00", end: "20:30" });
  });

  test("reads single times", () => {
    assert.deepEqual(findTimeRange("Starts 3:30 p.m."), { start: "15:30", end: null });
    assert.deepEqual(findTimeRange("Lunch at noon"), { start: "12:00", end: null });
    assert.deepEqual(findTimeRange("12am"), { start: "00:00", end: null });
  });

  test("does not mistake day numbers or words for times", () => {
    assert.deepEqual(findTimeRange("Oct 16"), { start: null, end: null });
    assert.deepEqual(findTimeRange("5 amazing speakers"), { start: null, end: null });
  });

  test("rejects impossible times", () => {
    assert.deepEqual(findTimeRange("13pm"), { start: null, end: null });
  });
});

describe("findDateRange", () => {
  const rangeOf = (text) => {
    const { start, end } = findDateRange(text, NOW);
    return [start && formatIsoDate(start), end && formatIsoDate(end)];
  };

  test("reads multi-day spans", () => {
    assert.deepEqual(rangeOf("Fall Break Oct 16–18"), ["2026-10-16", "2026-10-18"]);
    assert.deepEqual(rangeOf("October 16-18, 2027"), ["2027-10-16", "2027-10-18"]);
    assert.deepEqual(rangeOf("Oct 30 – Nov 2"), ["2026-10-30", "2026-11-02"]);
    assert.deepEqual(rangeOf("16 to 18 October"), ["2026-10-16", "2026-10-18"]);
    assert.deepEqual(rangeOf("10/16 - 10/18"), ["2026-10-16", "2026-10-18"]);
    assert.deepEqual(rangeOf("2026-10-16 to 2026-10-18"), ["2026-10-16", "2026-10-18"]);
  });

  test("rolls into the next year for spans across New Year", () => {
    assert.deepEqual(rangeOf("Winter break Dec 30 – Jan 2"), ["2026-12-30", "2027-01-02"]);
  });

  test("doesn't mistake a time for the end of a span", () => {
    assert.deepEqual(rangeOf("Oct 16 - 7pm"), ["2026-10-16", null]);
    assert.deepEqual(rangeOf("Oct 16 7-9pm"), ["2026-10-16", null]);
    assert.deepEqual(rangeOf("Oct 16-18:00"), ["2026-10-16", null]);
  });

  test("falls back to a single date", () => {
    assert.deepEqual(rangeOf("Fri, Oct 16 · 7pm"), ["2026-10-16", null]);
    assert.deepEqual(rangeOf("nothing here"), [null, null]);
  });
});

describe("date arithmetic", () => {
  test("adds days across months and years", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
    assert.equal(daysBetween("2026-10-16", "2026-11-02"), 17);
  });

  test("measures and shifts date-times", () => {
    assert.equal(minutesBetween("2026-10-16", "22:00", "2026-10-17", "01:00"), 180);
    assert.deepEqual(shiftDateTime("2026-10-16", "23:30", 90), { date: "2026-10-17", time: "01:00" });
  });

  test("addMinutes wraps past midnight", () => {
    assert.equal(addMinutes("23:30", 60), "00:30");
  });
});

describe("more ways to write dates", () => {
  test("reads shorthand and dotted dates", () => {
    assert.equal(dateOf("dinner tmrw"), "2026-10-05");
    assert.equal(dateOf("Hockey 11.21.26, 7 PM"), "2026-11-21");
    assert.equal(dateOf("Version 2.5 release"), null);
  });

  test("reads 'the 23rd', matching a named weekday", () => {
    assert.equal(dateOf("on the 23rd"), "2026-10-23");
    assert.equal(dateOf("Friday the 13th"), "2026-11-13");
  });

  test("'next Thursday' is the following week's Thursday", () => {
    assert.equal(dateOf("next Thursday"), "2026-10-15"); // today is Sunday Oct 4
    assert.equal(findDate("next Tuesday", new Date(2026, 9, 9)).getDate(), 13); // from Friday Oct 9
  });
});

describe("times without am or pm", () => {
  test("guesses from the hour and the words around it, and says so", () => {
    assert.deepEqual(findTimeRange("Thursday 6-8"), { start: "18:00", end: "20:00", guessed: "6-8" });
    assert.deepEqual(findTimeRange("brunch 11-1"), { start: "11:00", end: "13:00", guessed: "11-1" });
    assert.deepEqual(findTimeRange("dinner at 7"), { start: "19:00", end: null, guessed: "at 7" });
    assert.deepEqual(findTimeRange("breakfast at 8"), { start: "08:00", end: null, guessed: "at 8" });
    assert.deepEqual(findTimeRange("social 3:00-5:00"), { start: "15:00", end: "17:00", guessed: "3:00-5:00" });
  });

  test("leaves dates and counts alone", () => {
    assert.deepEqual(findTimeRange("Nov 25–29"), { start: null, end: null });
    assert.deepEqual(findTimeRange("16–18 October"), { start: null, end: null });
    assert.deepEqual(findTimeRange("at 5 people max"), { start: null, end: null });
  });

  test("reads 'between … and …' and 'noon–2'", () => {
    assert.deepEqual(findTimeRange("between 9 and 11 am"), { start: "09:00", end: "11:00" });
    assert.deepEqual(findTimeRange("noon–2pm"), { start: "12:00", end: "14:00" });
  });
});

describe("findDateTimeSpan", () => {
  test("reads a span with a time on each end", () => {
    const span = findDateTimeSpan("Hackathon Oct 17 9:00 AM – Oct 18 5:00 PM", NOW);
    assert.deepEqual(
      [formatIsoDate(span.start), span.startTime, formatIsoDate(span.end), span.endTime],
      ["2026-10-17", "09:00", "2026-10-18", "17:00"]
    );
    assert.equal(findDateTimeSpan("Oct 17 9:00 AM – 5:00 PM", NOW), null);
  });
});
