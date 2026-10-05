const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  boxFromPoints,
  clampBox,
  padBox,
  isTooSmall,
  moveBox,
  resizeBox,
  chooseTarget,
} = require("../src/lib/selection-geometry.js");

const VIEWPORT = { width: 1000, height: 800 };
const BOX = { left: 100, top: 100, right: 300, bottom: 200 };

describe("box helpers", () => {
  test("builds a box from two corners in any order", () => {
    assert.deepEqual(boxFromPoints({ x: 300, y: 200 }, { x: 100, y: 100 }), BOX);
  });

  test("pads and clamps to the viewport", () => {
    assert.deepEqual(padBox(BOX, 10, VIEWPORT), { left: 90, top: 90, right: 310, bottom: 210 });
    assert.deepEqual(padBox({ left: 2, top: 2, right: 998, bottom: 798 }, 10, VIEWPORT), {
      left: 0,
      top: 0,
      right: 1000,
      bottom: 800,
    });
    assert.deepEqual(clampBox({ left: -5, top: -5, right: 1200, bottom: 900 }, VIEWPORT), {
      left: 0,
      top: 0,
      right: 1000,
      bottom: 800,
    });
  });

  test("knows when a box is too small to use", () => {
    assert.equal(isTooSmall({ left: 0, top: 0, right: 5, bottom: 100 }), true);
    assert.equal(isTooSmall(BOX), false);
  });

  test("moves without leaving the viewport", () => {
    assert.deepEqual(moveBox(BOX, 50, 20, VIEWPORT), { left: 150, top: 120, right: 350, bottom: 220 });
    assert.deepEqual(moveBox(BOX, -500, 5000, VIEWPORT), { left: 0, top: 700, right: 200, bottom: 800 });
  });

  test("resizes by edges and corners, keeping a minimum size", () => {
    assert.deepEqual(resizeBox(BOX, "se", 50, 30, VIEWPORT), { left: 100, top: 100, right: 350, bottom: 230 });
    assert.deepEqual(resizeBox(BOX, "w", -40, 99, VIEWPORT), { left: 60, top: 100, right: 300, bottom: 200 });
    assert.deepEqual(resizeBox(BOX, "n", 0, 500, VIEWPORT), { left: 100, top: 176, right: 300, bottom: 200 });
    assert.deepEqual(resizeBox(BOX, "ne", 5000, -5000, VIEWPORT), { left: 100, top: 0, right: 1000, bottom: 200 });
  });
});

describe("chooseTarget", () => {
  const VIEWPORT_AREA = 1000 * 800;
  const candidate = (overrides) => ({
    area: 20_000,
    textLength: 60,
    hasDate: false,
    isMedia: false,
    eventCount: 0,
    ...overrides,
  });

  test("grows from the date line to the whole event card", () => {
    const chain = [
      candidate({ textLength: 12, hasDate: true, eventCount: 1 }), // "Oct 16, 7pm"
      candidate({ area: 60_000, textLength: 50, hasDate: true, eventCount: 1 }), // the event card
      candidate({ area: 200_000, textLength: 180, hasDate: true, eventCount: 3 }), // the list of events
    ];
    assert.equal(chooseTarget(chain, VIEWPORT_AREA), 1);
  });

  test("finds the card from its title, which has no date of its own", () => {
    const chain = [candidate({ textLength: 10 }), candidate({ area: 60_000, hasDate: true, eventCount: 1 })];
    assert.equal(chooseTarget(chain, VIEWPORT_AREA), 1);
  });

  test("picks a picture under the pointer", () => {
    assert.equal(chooseTarget([candidate({ isMedia: true, area: 90_000 })], VIEWPORT_AREA), 0);
    assert.equal(chooseTarget([candidate({ isMedia: true, area: 400 })], VIEWPORT_AREA), -1);
  });

  test("never picks most of the page or long articles", () => {
    assert.equal(chooseTarget([candidate({ area: 700_000, hasDate: true, eventCount: 1 })], VIEWPORT_AREA), -1);
    assert.equal(chooseTarget([candidate({ textLength: 5000, hasDate: true, eventCount: 1 })], VIEWPORT_AREA), -1);
    assert.equal(chooseTarget([], VIEWPORT_AREA), -1);
  });
});
