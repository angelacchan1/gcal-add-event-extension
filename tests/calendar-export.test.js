const { test } = require("node:test");
const assert = require("node:assert/strict");
const ICAL = require("ical.js");
const { serialize } = require("../src/lib/calendar-export.js");
const { directDefaults } = require("../src/lib/calendar-url.js");
test("exports escaped title and an all-day range", () => {
  const component = new ICAL.Component(
    ICAL.parse(serialize({ title: "Meeting, team; notes\nHello", date: "2026-10-22" }))
  );
  const event = component.getFirstSubcomponent("vevent");
  assert.equal(event.getFirstPropertyValue("summary"), "Meeting, team; notes\nHello");
  assert.equal(event.getFirstPropertyValue("dtstart").toString(), "2026-10-22");
  assert.equal(event.getFirstPropertyValue("dtend").toString(), "2026-10-23");
});
test("requires a title and real date for export", () =>
  assert.throws(() => serialize({ title: "Meeting" }), /valid date/));
test("Direct defaults roll over midnight and preserve explicit end times", () => {
  const defaulted = directDefaults(
    { title: "Meeting", date: "2026-10-22", startTime: "23:30", details: "Meeting at 11:30pm" },
    { duration: 90 }
  );
  assert.equal(defaulted.endDate, "2026-10-23");
  assert.equal(defaulted.endTime, "01:00");
  const explicit = directDefaults(
    { date: "2026-10-22", startTime: "14:00", endTime: "16:00", details: "2pm to 4pm" },
    { duration: 30 }
  );
  assert.equal(explicit.endTime, "16:00");
  assert.throws(() => directDefaults({ date: "2026-10-22" }, { requireTime: true }), /require a start time/);
});

test("direct capture defaults preserve exact page metadata and multi-day event times", () => {
  const page = {
    title: "Conference",
    date: "2026-10-22",
    startTime: "14:00",
    endDate: "2026-10-23",
    endTime: "17:00",
    details: "Conference details",
    fromPage: true,
  };
  const exact = directDefaults(page, { duration: 30 });
  assert.equal(exact.endDate, "2026-10-23");
  assert.equal(exact.endTime, "17:00");
  const multiDay = { ...page, fromPage: false, details: "Conference October 22, 2026 2pm to October 23, 2026 5pm" };
  assert.equal(directDefaults(multiDay, { duration: 30 }).endDate, "2026-10-23");
  assert.equal(directDefaults(multiDay, { duration: 30 }).endTime, "17:00");
});
