const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { findDate, findTimeRange, formatIsoDate, addMinutes } = require("../src/lib/date-parser.js");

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

describe("addMinutes", () => {
  test("wraps past midnight", () => {
    assert.equal(addMinutes("23:30", 60), "00:30");
  });
});
