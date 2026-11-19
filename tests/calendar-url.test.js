const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildCalendarUrl,
  checkEvent,
  prepareEvent,
  isCalendarUrl,
  canOpenDirectly,
} = require("../src/lib/calendar-url.js");

describe("direct Calendar minimum fields", () => {
  test("accepts title and date without optional fields", () => {
    assert.equal(canOpenDirectly({ title: "Festival", date: "2026-10-22" }), true);
    assert.equal(
      new URL(buildCalendarUrl({ title: "Festival", date: "2026-10-22" })).searchParams.get("dates"),
      "20261022/20261023"
    );
  });
  test("does not block optional-field warnings", () => {
    assert.equal(
      canOpenDirectly({
        title: "Meeting",
        date: "2026-10-22",
        startTime: "14:00",
        checks: [{ field: "startTime", message: "Confirm AM or PM" }],
      }),
      true
    );
  });
  test("rejects missing titles, missing dates and impossible dates", () => {
    for (const event of [
      { title: " ", date: "2026-10-22" },
      { title: "Meeting" },
      { title: "Meeting", date: "2026-02-30" },
      null,
    ])
      assert.equal(canOpenDirectly(event), false);
  });
});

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

  test("still builds a link for incomplete events, leaving the rest to Google Calendar", () => {
    const params = paramsOf(buildCalendarUrl({ ...BASE_EVENT, title: "", date: "" }));
    assert.equal(params.get("action"), "TEMPLATE");
    assert.equal(params.has("text"), false);
    assert.equal(params.has("dates"), false);
    assert.equal(params.get("location"), "Willard Straight Hall");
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

describe("checkEvent", () => {
  const NOW = new Date(2026, 9, 4, 12, 0);
  const messages = (event) => checkEvent(event, { now: NOW }).map((warning) => warning.message);

  test("a complete event has nothing to check", () => {
    assert.deepEqual(messages(BASE_EVENT), []);
  });

  test("explains what happens when details are missing", () => {
    assert.deepEqual(messages({ ...BASE_EVENT, title: "  " }), [
      "No title, so Google Calendar will show “(No title)”.",
    ]);
    assert.match(messages({ ...BASE_EVENT, date: "" })[0], /^No date/);
    assert.deepEqual(messages({ ...BASE_EVENT, startTime: "" }), [
      "No start time, so it will be added as an all-day event.",
    ]);
    assert.deepEqual(messages({ ...BASE_EVENT, endTime: "" }), ["No end time, so it will be 1 hour long."]);
  });

  test("flags events that end before they start, and fixes them in the link", () => {
    const event = { ...BASE_EVENT, endDate: "2026-10-16", endTime: "18:00" };
    assert.deepEqual(messages(event), ["The end is before the start, so it will be 1 hour long."]);
    assert.equal(paramsOf(buildCalendarUrl(event, "UTC")).get("dates"), "20261016T190000/20261016T200000");
    assert.deepEqual(messages({ ...BASE_EVENT, allDay: true, endDate: "2026-10-15" }), [
      "The end date is before the start, so it will be a one-day event.",
    ]);
  });

  test("flags unknown time zones, bad repeats, and past dates", () => {
    assert.deepEqual(messages({ ...BASE_EVENT, timeZone: "Nowhere/Land" }), [
      "Unknown time zone, so your own time zone will be used.",
    ]);
    const repeat = { freq: "WEEKLY", interval: 1, byDay: [], until: "2026-10-01" };
    assert.deepEqual(messages({ ...BASE_EVENT, repeat }), [
      "The repeat end date is before the event starts, so it will repeat with no end date.",
    ]);
    assert.deepEqual(messages({ ...BASE_EVENT, date: "2026-09-01", endDate: "2026-09-01" }), [
      "This date has already passed.",
    ]);
  });

  test("prepareEvent applies the same fallbacks", () => {
    const ready = prepareEvent({ ...BASE_EVENT, startTime: "" });
    assert.equal(ready.allDay, true);
    assert.equal(ready.startTime, "");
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

test("Calendar account routing overrides stale accounts without losing event details", () => {
  const { withAccount } = require("../src/lib/calendar-url.js");
  const url = new URL(
    withAccount(
      "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Review&authuser=0",
      "chosen@example.com"
    )
  );
  assert.equal(url.searchParams.get("authuser"), "chosen@example.com");
  assert.equal(url.searchParams.get("text"), "Review");
  assert.equal(new URL(withAccount(url.href, "")).searchParams.has("authuser"), false);
  assert.throws(() => withAccount("https://example.com/", "chosen@example.com"));
});

test("a timed AI event requires an explicit end time before building a Calendar destination", () => {
  const draft = { title: "Concert", date: "2027-04-02", startTime: "19:45", endTime: "", aiExtracted: true };
  assert.throws(() => prepareEvent(draft), /Choose an end time/);
  assert.match(checkEvent(draft).find((warning) => warning.field === "endTime").message, /No end time was provided/);
  assert.throws(() => buildCalendarUrl(draft, "UTC"), /Choose an end time/);
  assert.equal(prepareEvent({ ...draft, endTime: "21:15" }).endTime, "21:15");
});

test("direct capture preferences do not replace Gemini's explicit end time", () => {
  const { directDefaults } = require("../src/lib/calendar-url.js");
  const event = { title: "Concert", date: "2027-04-02", startTime: "19:45", endTime: "22:00", aiExtracted: true };
  assert.equal(directDefaults(event, { duration: 60 }).endTime, "22:00");
  assert.equal(directDefaults({ ...event, endTime: "" }, { duration: 60 }).endTime, "20:45");
});

test("direct actions preserve an existing local or manually edited end time", () => {
  const { directDefaults } = require("../src/lib/calendar-url.js");
  const event = {
    title: "Review",
    date: "2027-04-02",
    startTime: "14:00",
    endTime: "16:15",
    endDate: "2027-04-02",
    details: "Review notes",
  };
  assert.equal(directDefaults(event, { duration: 30 }).endTime, "16:15");
  assert.equal(directDefaults({ ...event, endTime: "" }, { duration: 45 }).endTime, "14:45");
});

test("a missing extracted end uses a labeled hour across midnight and leaves explicit ranges intact", () => {
  const { withDefaultEnd } = require("../src/lib/calendar-url.js");
  const result = withDefaultEnd({
    title: "Late meeting",
    date: "2026-12-31",
    startTime: "23:30",
    endTime: "",
    aiExtracted: true,
  });
  assert.equal(result.endDate, "2027-01-01");
  assert.equal(result.endTime, "00:30");
  assert.match(result.checks[0].message, /one-hour default/);
  assert.equal(withDefaultEnd({ ...result, endTime: "01:45" }).endTime, "01:45");
});
