const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  findTimeZone,
  isValidTimeZone,
  zonedTimeToUtc,
  utcToZoned,
  shortZoneName,
  zoneLabel,
  groupedTimeZones,
} = require("../src/lib/time-zones.js");

describe("findTimeZone", () => {
  test("reads abbreviations written right after a time", () => {
    assert.equal(findTimeZone("Fri 7-9pm ET"), "America/New_York");
    assert.equal(findTimeZone("Starts 10:30 AM (PST)"), "America/Los_Angeles");
    assert.equal(findTimeZone("19:00 CET"), "Europe/Paris");
    assert.equal(findTimeZone("noon UTC"), "UTC");
  });

  test("reads spelled-out US zones", () => {
    assert.equal(findTimeZone("Webinar at 2pm Central Time"), "America/Chicago");
    assert.equal(findTimeZone("3pm Pacific"), "America/Los_Angeles");
  });

  test("ignores look-alike words that aren't next to a time", () => {
    assert.equal(findTimeZone("PT session with Dr. Lee"), "");
    assert.equal(findTimeZone("CT scan results"), "");
    assert.equal(findTimeZone("Meet at 7pm"), "");
  });
});

describe("zonedTimeToUtc", () => {
  test("converts a wall-clock time in a zone to UTC", () => {
    assert.equal(zonedTimeToUtc("2026-10-16", "19:00", "America/New_York").toISOString(), "2026-10-16T23:00:00.000Z");
    assert.equal(
      zonedTimeToUtc("2026-12-10", "23:59:59", "America/New_York").toISOString(),
      "2026-12-11T04:59:59.000Z"
    );
  });

  test("handles the day daylight saving time ends", () => {
    // Nov 1, 2026: clocks fall back at 2am in New York.
    assert.equal(zonedTimeToUtc("2026-11-01", "12:00", "America/New_York").toISOString(), "2026-11-01T17:00:00.000Z");
  });
});

describe("utcToZoned", () => {
  test("reads the wall clock in a zone", () => {
    assert.deepEqual(utcToZoned(Date.UTC(2026, 9, 16, 23, 0), "America/Los_Angeles"), {
      date: "2026-10-16",
      time: "16:00",
    });
    assert.deepEqual(utcToZoned(Date.UTC(2026, 9, 16, 23, 0), "Asia/Tokyo"), { date: "2026-10-17", time: "08:00" });
  });

  test("names zones briefly", () => {
    assert.equal(shortZoneName("America/New_York", new Date(Date.UTC(2026, 9, 16))), "EDT");
    assert.equal(shortZoneName("America/New_York", new Date(Date.UTC(2026, 11, 16))), "EST");
  });
});

describe("zone helpers", () => {
  test("validates zone names", () => {
    assert.equal(isValidTimeZone("Asia/Tokyo"), true);
    assert.equal(isValidTimeZone("Mars/Olympus_Mons"), false);
    assert.equal(isValidTimeZone(""), false);
  });

  test("labels zones with their offset", () => {
    assert.equal(zoneLabel("America/New_York", new Date(Date.UTC(2026, 9, 4))), "New York (GMT-4)");
  });

  test("groups every zone by region", () => {
    const groups = groupedTimeZones();
    const america = groups.find((group) => group.region === "America");
    assert.ok(america.zones.some((zone) => zone.id === "America/New_York"));
    assert.ok(groups.some((group) => group.zones.some((zone) => zone.id === "UTC")));
  });
});
