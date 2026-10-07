// Semester Wrapped, the year heatmap, the popup's Recent list, and multi-event .ics files.
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const ICAL = require("ical.js");
const { computeWrapped, termFor } = require("../src/lib/wrapped.js");
const { yearGrid, levelFor } = require("../src/lib/heatmap.js");
const { createRecentCaptures } = require("../src/lib/recent-captures.js");
const { serializeMany } = require("../src/lib/calendar-export.js");

const record = (addedOn, eventDate, category = "academic", inputType = "text") => ({
  id: `${addedOn}-${eventDate}-${category}-${inputType}`,
  addedOn,
  eventDate,
  category,
  inputType,
});

describe("Semester Wrapped", () => {
  test("names the term", () => {
    assert.equal(termFor(new Date(2026, 9, 4)).name, "Fall 2026");
    assert.equal(termFor(new Date(2026, 1, 4)).name, "Spring 2026");
    assert.equal(termFor(new Date(2026, 6, 4)).name, "Summer 2026");
    assert.equal(termFor(new Date(2026, 7, 20)).name, "Fall 2026");
  });

  test("sums up the term's events", () => {
    const records = [
      record("2026-09-01", "2026-09-14", "academic", "screenshot"),
      record("2026-09-02", "2026-09-15", "academic", "screenshot"),
      record("2026-09-03", "2026-09-16", "social", "text"),
      record("2026-09-10", "2026-09-30", "academic", "image"),
      record("2026-05-01", "2026-05-02", "social", "text"), // last term
      { ...record("2026-09-05", "2026-09-05"), sample: true },
    ];
    const recap = computeWrapped(records, { now: new Date(2026, 9, 4) });
    assert.equal(recap.term, "Fall 2026");
    assert.equal(recap.total, 4);
    assert.deepEqual(recap.busiestWeek, { start: "2026-09-14", count: 3 });
    assert.deepEqual(recap.topCategory, { id: "academic", label: "Academic", count: 3, share: 75 });
    assert.deepEqual(recap.favoriteMethod, { inputType: "screenshot", label: "Screenshot", count: 2, share: 50 });
    assert.equal(recap.bestStreak, 3);
    assert.equal(recap.activeDays, 4);
    assert.deepEqual(
      recap.months.map((month) => `${month.label} ${month.count}`),
      ["Aug 0", "Sep 4", "Oct 0", "Nov 0", "Dec 0"]
    );
  });

  test("works with nothing added yet", () => {
    const recap = computeWrapped([], { now: new Date(2026, 9, 4) });
    assert.equal(recap.total, 0);
    assert.equal(recap.topCategory, null);
    assert.equal(recap.busiestWeek, null);
  });
});

describe("year heatmap", () => {
  test("ends with this week, Sunday at the top, shaded by count", () => {
    const now = new Date(2026, 9, 7); // a Wednesday
    const grid = yearGrid(
      [record("2026-10-05", "x"), record("2026-10-05", "y"), record("2026-10-06", "z"), record("2025-01-01", "old")],
      { now }
    );
    assert.equal(grid.weeks.length, 53);
    const lastWeek = grid.weeks[52];
    assert.deepEqual(
      lastWeek.map((day) => day.day),
      ["2026-10-04", "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-10"]
    );
    assert.deepEqual(
      lastWeek.map((day) => day.level),
      [0, 4, 2, 0, 0, 0, 0]
    );
    assert.deepEqual(
      lastWeek.map((day) => day.future),
      [false, false, false, false, true, true, true]
    );
    assert.equal(grid.total, 3, "older than the grid isn't counted");
    assert.equal(grid.activeDays, 2);
    assert.ok(grid.months.length >= 11 && grid.months.every((month) => month.label.length === 3));
  });

  test("levels run 0–4", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 8].map((count) => levelFor(count, 8)),
      [0, 1, 1, 2, 2, 4]
    );
  });
});

describe("recent captures", () => {
  function fakeStorage() {
    const data = {};
    return {
      async get(key) {
        return key in data ? { [key]: data[key] } : {};
      },
      async set(items) {
        Object.assign(data, items);
      },
    };
  }

  test("keeps the last five, newest first, and only Calendar links", async () => {
    const recent = createRecentCaptures(fakeStorage());
    for (let index = 1; index <= 7; index += 1) {
      await recent.add(
        { title: `Event ${index}`, date: "2026-10-16", startTime: "19:00", location: "Hall" },
        { link: index === 7 ? "https://evil.example/x" : "https://calendar.google.com/calendar/r", now: index }
      );
    }
    const list = await recent.list();
    assert.deepEqual(
      list.map((item) => item.title),
      ["Event 7", "Event 6", "Event 5", "Event 4", "Event 3"]
    );
    assert.equal(list[0].link, "");
    assert.equal(list[1].link, "https://calendar.google.com/calendar/r");
    await recent.clear();
    assert.deepEqual(await recent.list(), []);
  });

  test("skips events without a date", async () => {
    const recent = createRecentCaptures(fakeStorage());
    await recent.add({ title: "Someday", date: "" });
    assert.deepEqual(await recent.list(), []);
  });
});

describe("multi-event .ics", () => {
  test("holds every event with its reminders as alarms", () => {
    const text = serializeMany([
      { title: "Prelim 1", date: "2026-10-13", startTime: "19:30", endTime: "21:00", reminders: [1440, 60] },
      { title: "Fall break", date: "2026-10-10", endDate: "2026-10-13", allDay: true },
    ]);
    const calendar = new ICAL.Component(ICAL.parse(text));
    const events = calendar.getAllSubcomponents("vevent");
    assert.deepEqual(
      events.map((event) => event.getFirstPropertyValue("summary")),
      ["Prelim 1", "Fall break"]
    );
    const alarms = events[0].getAllSubcomponents("valarm");
    assert.deepEqual(
      alarms.map((alarm) => alarm.getFirstPropertyValue("trigger").toSeconds()),
      [-86400, -3600]
    );
    assert.equal(events[1].getAllSubcomponents("valarm").length, 0);
    assert.equal(events[1].getFirstPropertyValue("dtend").toString(), "2026-10-14");
    assert.throws(() => serializeMany([]), /Nothing to export/);
  });
});
