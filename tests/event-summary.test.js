const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { summarizeEvent } = require("../src/lib/event-summary.js");

const NOW = new Date(2026, 9, 4, 12, 0);
const OPTIONS = { now: NOW, locale: "en-US", userTimeZone: "America/Los_Angeles" };
// Intl uses thin and narrow no-break spaces in some formats; compare with plain spaces.
const plain = (summary) =>
  Object.fromEntries(
    Object.entries(summary).map(([key, value]) => [
      key,
      typeof value === "string" ? value.replace(/[\u2009\u202f]/g, " ") : value,
    ])
  );
const event = (overrides) => ({
  date: "2026-10-16",
  endDate: "2026-10-16",
  startTime: "19:00",
  endTime: "21:00",
  allDay: false,
  timeZone: "",
  repeat: null,
  ...overrides,
});

describe("summarizeEvent", () => {
  test("describes a timed event and how soon it is", () => {
    const summary = plain(summarizeEvent(event(), OPTIONS));
    assert.equal(summary.when, "Fri, Oct 16, 7:00 – 9:00 PM");
    assert.equal(summary.relative, "in 12 days");
    assert.equal(summary.local, "");
  });

  test("shows the user's own time for events in another zone", () => {
    const summary = plain(summarizeEvent(event({ timeZone: "America/New_York" }), OPTIONS));
    assert.equal(summary.when, "Fri, Oct 16, 7:00 – 9:00 PM EDT");
    assert.equal(summary.local, "Fri, Oct 16, 4:00 – 6:00 PM your time");
  });

  test("describes all-day and multi-day events", () => {
    assert.equal(
      plain(summarizeEvent(event({ allDay: true, startTime: "", endTime: "" }), OPTIONS)).when,
      "Fri, Oct 16"
    );
    assert.equal(
      plain(summarizeEvent(event({ allDay: true, endDate: "2026-10-18" }), OPTIONS)).when,
      "Fri, Oct 16 – Sun, Oct 18"
    );
  });

  test("says tomorrow, and flags past events", () => {
    assert.equal(summarizeEvent(event({ date: "2026-10-05", endDate: "2026-10-05" }), OPTIONS).relative, "tomorrow");
    const past = summarizeEvent(event({ date: "2026-10-01", endDate: "2026-10-01" }), OPTIONS);
    assert.equal(past.isPast, true);
  });

  test("a repeating series that continues isn't in the past", () => {
    const repeat = { freq: "WEEKLY", interval: 1, byDay: ["TH"], until: "2026-12-10" };
    const summary = plain(summarizeEvent(event({ date: "2026-10-01", endDate: "2026-10-01", repeat }), OPTIONS));
    assert.equal(summary.isPast, false);
    assert.equal(summary.repeat, "Weekly on Thursday until Thu, Dec 10");
  });

  test("returns blanks without a date", () => {
    assert.deepEqual(summarizeEvent({ date: "" }, OPTIONS), {
      when: "",
      local: "",
      relative: "",
      isPast: false,
      repeat: "",
    });
  });
});
