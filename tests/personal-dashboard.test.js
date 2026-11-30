const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const personal = require("../src/lib/personal-dashboard.js");

describe("personal preferences", () => {
  it("validates categories and bounds the display name", () => {
    assert.deepEqual(personal.sanitize(null), { name: "", category: "all" });
    assert.equal(personal.sanitize({ category: "invalid" }).category, "all");
    assert.equal(personal.sanitize({ name: "x".repeat(100), category: "social" }).name.length, 40);
    // A weekly goal saved by an older version is dropped.
    assert.deepEqual(personal.sanitize({ name: "Ana", goal: 10, category: "social" }), {
      name: "Ana",
      category: "social",
    });
    assert.equal(personal.sanitize({ category: "social" }).category, "social");
  });
});
describe("personal week planner", () => {
  it("starts on Monday across month and year boundaries", () => {
    assert.deepEqual(personal.weekDays(new Date(2027, 0, 3)), [
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });
  it("moves weeks without mutating the clock", () => {
    const now = new Date(2026, 9, 5);
    assert.equal(personal.weekDays(now, -1)[0], "2026-09-28");
    assert.equal(personal.weekDays(now, 1)[0], "2026-10-12");
    assert.equal(now.getDate(), 5);
  });
});
