const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { looksOffCampus, travelEvent, placeName } = require("../src/lib/travel.js");

describe("looksOffCampus", () => {
  test("recognizes street addresses and towns", () => {
    for (const place of [
      "Ithaca Bakery, 400 N Meadow St, Ithaca, NY 14850",
      "130 College Ave",
      "1600 Amphitheatre Parkway",
      "Brooklyn, NY",
      "Collegetown 14850",
    ]) {
      assert.equal(looksOffCampus(place), true, place);
    }
  });

  test("leaves rooms, buildings, and online places alone", () => {
    for (const place of ["Room 101", "Willard Straight Hall", "Olin Library 2nd floor", "Zoom", "Online", ""]) {
      assert.equal(looksOffCampus(place), false, place);
    }
  });
});

describe("travelEvent", () => {
  const event = {
    title: "Dinner",
    date: "2026-10-16",
    startTime: "19:00",
    endDate: "2026-10-16",
    endTime: "20:30",
    allDay: false,
    timeZone: "",
    location: "Ithaca Bakery, 400 N Meadow St",
    details: "",
    repeat: null,
    category: "social",
  };

  test("blocks the minutes before the event, at the same place", () => {
    const block = travelEvent(event, 15);
    assert.equal(block.title, "Travel to Ithaca Bakery");
    assert.deepEqual(
      [block.date, block.startTime, block.endDate, block.endTime],
      ["2026-10-16", "18:45", "2026-10-16", "19:00"]
    );
    assert.equal(block.details, "Leave for “Dinner”.");
    assert.equal(block.location, event.location);
  });

  test("crosses midnight for a one-off event, but not for a repeating one", () => {
    const early = travelEvent({ ...event, startTime: "00:10" }, 30);
    assert.deepEqual([early.date, early.startTime], ["2026-10-15", "23:40"]);
    const repeating = {
      ...event,
      startTime: "00:10",
      repeat: { freq: "WEEKLY", interval: 1, byDay: ["FR"], until: "" },
    };
    assert.equal(travelEvent(repeating, 30), null);
  });

  test("needs a start time", () => {
    assert.equal(travelEvent({ ...event, allDay: true, startTime: "" }, 15), null);
    assert.equal(travelEvent(event, 0), null);
  });

  test("shortens long place names", () => {
    assert.equal(placeName(`${"A".repeat(70)}, Main St`).length, 58);
  });
});
