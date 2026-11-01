const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { headlineFromLines } = require("../src/lib/ocr-headline.js");

const line = (text, height, confidence = 90) => ({ text, height, confidence });

describe("headlineFromLines", () => {
  test("a flyer's biggest words, not its small print at the top", () => {
    const lines = [
      line("Co-Sponsored by", 22),
      line("Cornell CSA", 36),
      line("MID-", 114),
      line("AUTUMN", 110),
      line("FESTIVAL", 112),
      line("OCT 2, 2026", 55),
      line("8:00PM - 12:00AM", 31),
      line("Ho Plaza", 30),
    ];
    assert.equal(headlineFromLines(lines), "MID-AUTUMN FESTIVAL");
  });

  test("nothing when every line is about the same size (a page of text, not a flyer)", () => {
    assert.equal(headlineFromLines([line("Team meeting", 30), line("Friday at 3pm", 28), line("Room 101", 29)]), "");
  });

  test("skips big lines that are unreadable or have no words", () => {
    const lines = [line("~~~~", 140, 20), line("2026", 120), line("Spring Gala", 80), line("April 4 at 7pm", 30)];
    assert.equal(headlineFromLines(lines), "Spring Gala");
  });

  test("nothing from a single line", () => {
    assert.equal(headlineFromLines([line("Spring Gala", 80)]), "");
  });
});
