const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { parseEvent } = require("../src/lib/event-parser.js");
const { alternativesFor, nextChoice } = require("../src/lib/alternatives.js");

const NOW = new Date(2026, 9, 4, 12, 0);
const alternativesOf = (text) => alternativesFor(parseEvent(text, NOW), NOW);

describe("alternativesFor", () => {
  test("is sure when the text names one date and one time", () => {
    assert.deepEqual(alternativesOf("Fall Mixer\nFri, Oct 16 · 7-9pm\nWillard Straight Hall"), {
      date: [],
      startTime: [],
    });
  });

  test("offers the other dates the text mentions, the parser's pick first", () => {
    const { date } = alternativesOf("Info session Oct 14. Backup date: Oct 21 if it rains.");
    assert.deepEqual(date, ["2026-10-14", "2026-10-21"]);
  });

  test("offers other start times (doors vs. show)", () => {
    const { startTime } = alternativesOf("Concert Oct 16\nDoors 6:30pm · Show 8pm");
    assert.deepEqual(startTime, ["18:30", "20:00"]);
  });

  test("ignores RSVP and deadline dates, and repeating events' end dates", () => {
    assert.deepEqual(alternativesOf("Career fair Oct 20, 11am\nRSVP by Oct 15").date, []);
    assert.deepEqual(alternativesOf("Yoga every Tuesday 7pm until Dec 1").date, []);
  });
});

test("nextChoice cycles through the list", () => {
  const list = ["2026-10-14", "2026-10-21", "2026-10-28"];
  assert.equal(nextChoice(list, "2026-10-14"), "2026-10-21");
  assert.equal(nextChoice(list, "2026-10-28"), "2026-10-14");
  assert.equal(nextChoice(list, "2026-11-01"), "2026-10-14");
  assert.equal(nextChoice([], "x"), "x");
});
