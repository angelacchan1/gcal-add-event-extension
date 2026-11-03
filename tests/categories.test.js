const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { suggestCategory, categoryLabel, isValidCategory, CATEGORIES } = require("../src/lib/categories.js");

describe("suggestCategory", () => {
  test("matches keywords in the title or details", () => {
    assert.equal(suggestCategory({ title: "Morning Yoga Flow" }), "fitness");
    assert.equal(suggestCategory({ title: "CS 4780", details: "Lecture in Gates G01" }), "academic");
    assert.equal(suggestCategory({ title: "Team standup" }), "work");
    assert.equal(suggestCategory({ title: "Fall mixer" }), "social");
  });

  test("keywords win over time of day", () => {
    assert.equal(suggestCategory({ title: "Spin class", startTime: "07:00" }), "fitness");
  });

  test("falls back to Before lunch for morning events", () => {
    assert.equal(suggestCategory({ title: "Coffee with Sam", startTime: "10:30" }), "before-lunch");
    assert.equal(suggestCategory({ title: "Coffee with Sam", startTime: "12:00" }), "other");
  });

  test("all-day events without keywords are Other", () => {
    assert.equal(suggestCategory({ title: "Something", startTime: "", allDay: true }), "other");
  });

  test("doesn't match keywords inside other words", () => {
    assert.equal(suggestCategory({ title: "Classical concert" }), "social"); // "concert", not "class"
    assert.equal(suggestCategory({ title: "Labor Day" }), "other"); // "Labor" is not "lab"
  });

  test("music nights and markets are Social", () => {
    assert.equal(suggestCategory({ title: "Jazz on the Quad" }), "social");
    assert.equal(suggestCategory({ title: "Night Market" }), "social");
    assert.equal(suggestCategory({ title: "Live music at the pub" }), "social");
  });
});

describe("category helpers", () => {
  test("labels and validation", () => {
    assert.equal(categoryLabel("before-lunch"), "Before lunch");
    assert.equal(categoryLabel("nonsense"), "Other");
    assert.equal(isValidCategory("fitness"), true);
    assert.equal(isValidCategory("<script>"), false);
  });

  test("category order is fixed (dashboard colors depend on it)", () => {
    assert.deepEqual(
      CATEGORIES.map((category) => category.id),
      ["fitness", "before-lunch", "academic", "social", "work", "other"]
    );
  });
});

describe("suggestCategory: title first", () => {
  test("the title outweighs words elsewhere in the text", () => {
    assert.equal(suggestCategory({ title: "Resume review", details: "Snacks at the party room" }), "work");
    assert.equal(suggestCategory({ title: "Résumé review" }), "work"); // accents don't matter
  });
});

test("custom category labels survive validation without allowing markup or unbounded names", () => {
  assert.equal(isValidCategory("custom:Personal projects"), true);
  assert.equal(categoryLabel("custom:Personal projects"), "Personal projects");
  assert.equal(isValidCategory("custom:<script>"), false);
  assert.equal(isValidCategory("custom:" + "x".repeat(41)), false);
  assert.equal(isValidCategory("custom:   "), false);
});
