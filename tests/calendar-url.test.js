const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { buildCalendarUrl, validateEvent, isCalendarUrl } = require("../src/lib/calendar-url.js");

const BASE_EVENT = {
  title: "Fall Mixer",
  date: "2026-10-16",
  startTime: "19:00",
  endTime: "21:00",
  allDay: false,
  location: "Willard Straight Hall",
  details: "Bring a friend",
};

const paramsOf = (url) => new URL(url).searchParams;

describe("buildCalendarUrl", () => {
  test("builds a timed event link with the time zone", () => {
    const params = paramsOf(buildCalendarUrl(BASE_EVENT, "America/New_York"));
    assert.equal(params.get("action"), "TEMPLATE");
    assert.equal(params.get("text"), "Fall Mixer");
    assert.equal(params.get("dates"), "20261016T190000/20261016T210000");
    assert.equal(params.get("ctz"), "America/New_York");
    assert.equal(params.get("location"), "Willard Straight Hall");
    assert.equal(params.get("details"), "Bring a friend");
  });

  test("uses an exclusive end date for all-day events", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, allDay: true }));
    assert.equal(params.get("dates"), "20261016/20261017");
    assert.equal(params.get("ctz"), null);
  });

  test("rolls the end into the next day for overnight events", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, startTime: "22:00", endTime: "01:00" }));
    assert.equal(params.get("dates"), "20261016T220000/20261017T010000");
  });

  test("handles month and year boundaries", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, date: "2026-12-31", allDay: true }));
    assert.equal(params.get("dates"), "20261231/20270101");
  });

  test("omits empty optional fields", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, location: "", details: "  " }));
    assert.equal(params.has("location"), false);
    assert.equal(params.has("details"), false);
  });

  test("caps long details so the link stays usable", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, details: "a".repeat(5000) }));
    assert.equal(params.get("details").length, 1500);
  });

  test("throws a readable error for invalid events", () => {
    assert.throws(() => buildCalendarUrl({ ...BASE_EVENT, title: "", date: "" }), /Add a title\. Pick a date\./);
  });
});

describe("buildCalendarUrl: end dates, time zones, repeats", () => {
  test("spans several days for multi-day events", () => {
    const allDay = paramsOf(buildCalendarUrl({ ...BASE_EVENT, allDay: true, endDate: "2026-10-18" }));
    assert.equal(allDay.get("dates"), "20261016/20261019");
    const timed = paramsOf(buildCalendarUrl({ ...BASE_EVENT, endDate: "2026-10-18", endTime: "17:00" }, "UTC"));
    assert.equal(timed.get("dates"), "20261016T190000/20261018T170000");
  });

  test("uses the event's own time zone over the default", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, timeZone: "Europe/Paris" }, "America/New_York"));
    assert.equal(params.get("ctz"), "Europe/Paris");
  });

  test("adds a repeat rule", () => {
    const repeat = { freq: "WEEKLY", interval: 1, byDay: ["FR"], until: "2026-12-11" };
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, repeat }, "America/New_York"));
    assert.equal(params.get("recur"), "RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20261212T045959Z");
  });
});

describe("validateEvent", () => {
  test("requires times unless the event is all day", () => {
    assert.deepEqual(validateEvent({ ...BASE_EVENT, startTime: "" }), ["Pick a start time, or choose All day."]);
    assert.deepEqual(validateEvent({ ...BASE_EVENT, startTime: "", endTime: "", allDay: true }), []);
  });

  test("rejects events that end before they start", () => {
    assert.deepEqual(validateEvent({ ...BASE_EVENT, endDate: "2026-10-16", endTime: "18:00" }), [
      "The event ends before it starts.",
    ]);
    assert.deepEqual(validateEvent({ ...BASE_EVENT, allDay: true, endDate: "2026-10-15" }), [
      "The event ends before it starts.",
    ]);
  });

  test("rejects unknown time zones and bad repeats", () => {
    assert.deepEqual(validateEvent({ ...BASE_EVENT, timeZone: "Nowhere/Land" }), ["Pick a valid time zone."]);
    const repeat = { freq: "WEEKLY", interval: 1, byDay: [], until: "2026-10-01" };
    assert.deepEqual(validateEvent({ ...BASE_EVENT, repeat }), ["The repeat end date is before the event starts."]);
  });
});

describe("isCalendarUrl", () => {
  test("only accepts Google Calendar's create page", () => {
    assert.equal(isCalendarUrl(buildCalendarUrl(BASE_EVENT)), true);
    assert.equal(isCalendarUrl("https://calendar.google.com.evil.example/calendar/render"), false);
    assert.equal(isCalendarUrl("javascript:alert(1)"), false);
    assert.equal(isCalendarUrl("not a url"), false);
  });
});
