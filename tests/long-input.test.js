const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const parser = require("../src/lib/event-parser.js");

// A whole page highlighted, a timetable, or a long paste must never freeze the tab. Each of these took
// from 20 seconds to several minutes before the reader looked at each word only a bounded number of times.
const NOW = new Date("2026-10-07T12:00:00Z");
const LIMIT_MS = 3000; // far above the real time (well under a second), so slow computers don't fail it

describe("long input stays fast", () => {
  const shapes = {
    "a long line without spaces": "a".repeat(100_000),
    "a long number": "1".repeat(100_000),
    "a timetable of numbers": "1 ".repeat(25_000),
    "time-zone names": "ET PT CT ".repeat(5_000),
    "repeated dates": "Oct 14, ".repeat(6_000),
    "repeated weekdays": "Monday, ".repeat(6_000),
    "repeated repeat words": "every ".repeat(8_000) + "Tuesday",
    "a meeting link inside a long word": `${"x".repeat(50_000)}zoom.us/j/1`,
  };
  for (const [name, text] of Object.entries(shapes)) {
    test(name, () => {
      const started = Date.now();
      const drafts = parser.parseEvents(text, NOW);
      assert.ok(Array.isArray(drafts));
      assert.ok(Date.now() - started < LIMIT_MS, `${name} took ${Date.now() - started}ms`);
    });
  }
});
