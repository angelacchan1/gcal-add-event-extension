const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { evaluate, scoreField, tuning, holdout } = require("../scripts/evaluate-accuracy.js");
const { parseEvents } = require("../src/lib/event-parser.js");
const { builtinConfidence } = require("../src/lib/reader-vote.js");
const alternatives = require("../src/lib/alternatives.js");

/** @param {{ correct: number, total: number }} entry */
const rate = (entry) => entry.correct / entry.total;

// Guards against regressions. See `npm run accuracy` for the full report.
describe("parser accuracy on realistic samples", () => {
  test("tuning set stays near-perfect", () => {
    const { all, misses } = evaluate(tuning);
    assert.ok(
      rate(all) >= 0.97,
      `overall ${(rate(all) * 100).toFixed(0)}%; misses: ${JSON.stringify(misses, null, 1)}`
    );
  });

  test("held-out set stays above 90%, with dates and times above 95%", () => {
    const { all, tally } = evaluate(holdout);
    assert.ok(rate(all) >= 0.9, `overall ${(rate(all) * 100).toFixed(0)}%`);
    for (const field of ["date", "startTime"]) assert.ok(rate(tally.get(field)) >= 0.95, `${field} accuracy`);
  });
});

// Text the built-in reader is sure of skips the AI (src/lib/reader-vote.js), so it has to be right there.
test("every sample the built-in reader is sure of, it reads right", () => {
  let sure = 0;
  for (const { CASES, NOW } of [tuning, holdout]) {
    for (const { text, expected } of CASES) {
      const drafts = parseEvents(text, NOW);
      if (!builtinConfidence(text, drafts, { alternatives, now: NOW }).sure) continue;
      sure++;
      for (const [field, value] of Object.entries(expected)) {
        // The category is suggested afterwards, whichever reader read the event.
        if (field === "category") continue;
        const { ok, actual } = scoreField(field, value, drafts[0]);
        assert.ok(ok, `${JSON.stringify(text)}: ${field} was ${JSON.stringify(actual)}, not ${JSON.stringify(value)}`);
      }
    }
  }
  assert.ok(sure >= 15, `only ${sure} samples were sure`);
});
