const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { joinPiecesIntoLines } = require("../src/content/text-extractor.js");

describe("joinPiecesIntoLines", () => {
  test("orders pieces by position and breaks lines by vertical gap", () => {
    const text = joinPiecesIntoLines([
      { text: "7-9pm", top: 40, left: 90 },
      { text: "Fall Mixer", top: 10, left: 0 },
      { text: "Fri, Oct 16", top: 41, left: 0 },
    ]);
    assert.equal(text, "Fall Mixer\nFri, Oct 16 7-9pm");
  });

  test("returns an empty string when nothing was captured", () => {
    assert.equal(joinPiecesIntoLines([]), "");
  });
});
