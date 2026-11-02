const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { joinPiecesIntoLines, altTextOf } = require("../src/content/text-extractor.js");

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

describe("altTextOf", () => {
  test("keeps only the words a social site read in the picture, not who posted it or when", () => {
    assert.equal(
      altTextOf(
        "Photo by Cornell Chinese Students Association on September 04, 2026. May be an image of text that says 'FREP & TREP applications Due 09.17.26 @ 11:59PM LINK IN BIO'."
      ),
      "FREP & TREP applications Due 09.17.26 @ 11:59PM LINK IN BIO"
    );
  });

  test("drops a description with no words read in the picture", () => {
    assert.equal(
      altTextOf("Photo by Cornell CSA on September 04, 2026. May be an image of 3 people and outdoors."),
      ""
    );
    assert.equal(altTextOf("Photo shared by Cornell CSA on September 04, 2026 tagging @cornellsa."), "");
  });

  test("leaves alt text a person wrote as it is", () => {
    assert.equal(altTextOf("Fall Mixer flyer, Oct 16 at 7pm"), "Fall Mixer flyer, Oct 16 at 7pm");
    assert.equal(
      altTextOf("Join CSA for our 16th Annual Mid-Autumn Festival on October 2!"),
      "Join CSA for our 16th Annual Mid-Autumn Festival on October 2!"
    );
  });
});
