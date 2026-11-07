const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { shareUrl, qrPath, fileNameFor } = require("../src/lib/share.js");

const event = {
  title: "Fall Mixer",
  date: "2026-10-16",
  startTime: "19:00",
  endDate: "2026-10-16",
  endTime: "21:00",
  allDay: false,
  timeZone: "",
  location: "Willard Straight Hall",
  details: "Private notes from an email: call Sam at 555-0100",
  repeat: null,
};

describe("shareUrl", () => {
  test("is a Google Calendar add link without the captured notes", () => {
    const url = new URL(shareUrl(event, "America/New_York"));
    assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
    assert.equal(url.searchParams.get("text"), "Fall Mixer");
    assert.equal(url.searchParams.get("dates"), "20261016T190000/20261016T210000");
    assert.equal(url.searchParams.get("location"), "Willard Straight Hall");
    assert.equal(url.searchParams.get("details"), null);
  });

  test("keeps the event's own web page as its notes", () => {
    const url = new URL(shareUrl({ ...event, url: "https://events.example.edu/mixer" }, "UTC"));
    assert.equal(url.searchParams.get("details"), "https://events.example.edu/mixer");
    assert.equal(new URL(shareUrl({ ...event, url: "javascript:alert(1)" }, "UTC")).searchParams.get("details"), null);
  });
});

describe("qrPath", () => {
  test("draws a square code with a quiet zone, one path of dark squares", () => {
    const { size, path } = qrPath(shareUrl(event, "UTC"));
    assert.ok(size >= 25 + 8, `size ${size}`);
    assert.match(path, /^(M\d+ \d+h1v1h-1z)+$/);
    // The three finder patterns start right inside the quiet zone.
    assert.ok(path.startsWith("M4 4h1v1h-1z"));
  });

  test("refuses empty or overly long text", () => {
    assert.throws(() => qrPath(""), /Nothing/);
    assert.throws(() => qrPath("x".repeat(1201)), /too long/);
  });
});

test("names the downloaded QR file after the event", () => {
  assert.equal(fileNameFor("Fall Mixer @ Willard!", "svg"), "fall-mixer-willard-qr.svg");
  assert.equal(fileNameFor("", "png"), "event-qr.png");
});

test("imported series require file sharing and preserve recurrence without private notes", () => {
  const { sharedEvent } = require("../src/lib/share.js");
  const { serialize } = require("../src/lib/calendar-export.js");
  const { parse } = require("../src/lib/calendar-import.js");
  const series = {
    ...event,
    timeZone: "UTC",
    recurrenceRules: ["RRULE:FREQ=WEEKLY;BYDAY=FR", "EXDATE:20261023T190000Z"],
  };
  assert.throws(() => shareUrl(series, "UTC"), /\.ics.*repeats and exclusions/);
  const exported = serialize(sharedEvent(series));
  assert.ok(!exported.includes("555-0100"));
  assert.deepEqual(parse(exported).events[0].recurrenceRules, series.recurrenceRules);
  assert.equal(series.details, event.details);
});
