const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { evaluate, tuning, holdout } = require("../scripts/evaluate-accuracy.js");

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
