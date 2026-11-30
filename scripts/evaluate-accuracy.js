/**
 * Scores the event parser against the accuracy test sets, field by field.
 *
 *   npm run accuracy                     tuning set (tests/fixtures/accuracy-cases.js)
 *   npm run accuracy -- --holdout        held-out set (never tuned against)
 *   npm run accuracy -- --all            also list every miss
 */
const tuning = require("../tests/fixtures/accuracy-cases.js");
const holdout = require("../tests/fixtures/accuracy-holdout.js");
const { parseEvents } = require("../src/lib/event-parser.js");
const categories = require("../src/lib/categories.js");

/** @param {unknown} text */
const comparable = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** @param {any} repeat */
function describeRepeat(repeat) {
  if (!repeat) return "";
  const days = repeat.byDay?.length ? `:${repeat.byDay.join(",")}` : "";
  const until = repeat.until ? `:until ${repeat.until}` : "";
  return `${repeat.freq}${days || until}`;
}

/**
 * @param {string} field
 * @param {any} expected
 * @param {any} draft
 * @returns {{ ok: boolean, actual: any }}
 */
function scoreField(field, expected, draft) {
  switch (field) {
    case "title":
      return { ok: comparable(draft.title) === comparable(expected), actual: draft.title };
    case "titleIncludes":
      return { ok: comparable(draft.title).includes(comparable(expected)), actual: draft.title };
    case "location":
      return { ok: comparable(draft.location) === comparable(expected), actual: draft.location };
    case "category":
      return { ok: categories.suggestCategory(draft) === expected, actual: categories.suggestCategory(draft) };
    case "repeat": {
      const actual = describeRepeat(draft.repeat);
      const wanted = expected.includes("until") ? `${draft.repeat?.freq}:until ${draft.repeat?.until}` : actual;
      return { ok: (expected.includes("until") ? wanted : actual) === expected, actual };
    }
    default:
      return { ok: draft[field] === expected, actual: draft[field] };
  }
}

/**
 * Runs every case; returns per-field tallies and the misses.
 * @param {{ CASES: any[], NOW: Date }} [set]
 */
function evaluate({ CASES, NOW } = tuning) {
  const tally = new Map();
  const misses = [];
  const count = (field, ok) => {
    const entry = tally.get(field) ?? { correct: 0, total: 0 };
    entry.total += 1;
    if (ok) entry.correct += 1;
    tally.set(field, entry);
  };

  for (const testCase of CASES) {
    const drafts = parseEvents(testCase.text, NOW);
    if (testCase.expected.events) {
      const titles = drafts.map((draft) => draft.title);
      const ok = comparable(titles) === comparable(testCase.expected.events);
      count("events", ok);
      if (!ok)
        misses.push({ text: testCase.text, field: "events", expected: testCase.expected.events, actual: titles });
      continue;
    }
    const [draft] = drafts;
    for (const [field, expected] of Object.entries(testCase.expected)) {
      const { ok, actual } = scoreField(field, expected, draft);
      count(field === "titleIncludes" ? "title" : field, ok);
      if (!ok) misses.push({ text: testCase.text, field, expected, actual });
    }
  }
  const all = [...tally.values()].reduce(
    (sum, entry) => ({ correct: sum.correct + entry.correct, total: sum.total + entry.total }),
    { correct: 0, total: 0 }
  );
  return { tally, all, misses, caseCount: CASES.length };
}

function main() {
  const useHoldout = process.argv.includes("--holdout");
  const { tally, all, misses, caseCount } = evaluate(useHoldout ? holdout : tuning);
  const percent = ({ correct, total }) => `${((correct / total) * 100).toFixed(0)}%`.padStart(5);
  console.log(`Accuracy on ${caseCount} ${useHoldout ? "held-out" : "tuning"} samples\n`);
  for (const [field, entry] of [...tally.entries()].sort()) {
    console.log(`  ${field.padEnd(10)} ${percent(entry)}  (${entry.correct}/${entry.total})`);
  }
  console.log(`\n  ${"overall".padEnd(10)} ${percent(all)}  (${all.correct}/${all.total})`);
  if (process.argv.includes("--all") && misses.length) {
    console.log("\nMisses:");
    for (const miss of misses) {
      console.log(
        `\n  ${JSON.stringify(miss.text.slice(0, 90))}\n    ${miss.field}: expected ${JSON.stringify(miss.expected)}, got ${JSON.stringify(miss.actual)}`
      );
    }
  }
}

if (require.main === module) main();

module.exports = { evaluate, scoreField, tuning, holdout };
