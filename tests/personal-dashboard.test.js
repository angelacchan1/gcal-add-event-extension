const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const personal = require("../src/lib/personal-dashboard.js");

describe("personal preferences", () => {
  it("validates goals and categories and bounds the display name", () => {
    assert.deepEqual(personal.sanitize(null), { name: "", goal: 5, category: "all" });
    assert.equal(personal.sanitize({ goal: 0, category: "invalid" }).goal, 5);
    assert.equal(personal.sanitize({ goal: 101 }).goal, 5);
    assert.equal(personal.sanitize({ goal: 1.5 }).goal, 5);
    assert.equal(personal.sanitize({ name: "x".repeat(100), category: "social", goal: 10 }).name.length, 40);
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
