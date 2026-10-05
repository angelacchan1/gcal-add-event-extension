const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  findRecurrence,
  withoutRepeatEnd,
  finishRule,
  firstOccurrenceOnOrAfter,
  describeRecurrence,
  recurrenceOptions,
  kindOf,
  validateRecurrence,
  toRRule,
} = require("../src/lib/recurrence.js");

// Sunday, October 4, 2026.
const NOW = new Date(2026, 9, 4, 12, 0);
const pattern = (text) => {
  const rule = findRecurrence(text, NOW);
  return rule && { freq: rule.freq, interval: rule.interval, byDay: rule.byDay };
};

describe("findRecurrence", () => {
  test("reads weekday patterns", () => {
    assert.deepEqual(pattern("every Tuesday at 7"), { freq: "WEEKLY", interval: 1, byDay: ["TU"] });
    assert.deepEqual(pattern("Tuesdays & Thursdays"), { freq: "WEEKLY", interval: 1, byDay: ["TU", "TH"] });
    assert.deepEqual(pattern("every Mon/Wed/Fri"), { freq: "WEEKLY", interval: 1, byDay: ["MO", "WE", "FR"] });
    assert.deepEqual(pattern("every other Wednesday"), { freq: "WEEKLY", interval: 2, byDay: ["WE"] });
    assert.deepEqual(pattern("Mon–Fri 9-5"), { freq: "WEEKLY", interval: 1, byDay: ["MO", "TU", "WE", "TH", "FR"] });
  });

  test("reads monthly patterns", () => {
    assert.deepEqual(pattern("first Friday of every month"), { freq: "MONTHLY", interval: 1, byDay: ["1FR"] });
    assert.deepEqual(pattern("Last Mondays"), { freq: "MONTHLY", interval: 1, byDay: ["-1MO"] });
    assert.deepEqual(pattern("every month"), { freq: "MONTHLY", interval: 1, byDay: [] });
  });

  test("reads intervals and adverbs", () => {
    assert.deepEqual(pattern("every 3 days"), { freq: "DAILY", interval: 3, byDay: [] });
    assert.deepEqual(pattern("biweekly"), { freq: "WEEKLY", interval: 2, byDay: [] });
    assert.deepEqual(pattern("Spin, daily at 6am"), { freq: "DAILY", interval: 1, byDay: [] });
    assert.deepEqual(pattern("meets weekly."), { freq: "WEEKLY", interval: 1, byDay: [] });
    assert.deepEqual(pattern("held annually"), { freq: "YEARLY", interval: 1, byDay: [] });
  });

  test("reads schedules written as day lists", () => {
    assert.deepEqual(pattern("Mon/Wed/Fri 10:10am"), { freq: "WEEKLY", interval: 1, byDay: ["MO", "WE", "FR"] });
    assert.deepEqual(pattern("meets Tues and Thurs"), { freq: "WEEKLY", interval: 1, byDay: ["TU", "TH"] });
    assert.deepEqual(pattern("MWF 9:05"), { freq: "WEEKLY", interval: 1, byDay: ["MO", "WE", "FR"] });
    assert.deepEqual(pattern("every first Friday"), { freq: "MONTHLY", interval: 1, byDay: ["1FR"] });
  });

  test("a two-day weekend event isn't a weekly repeat", () => {
    assert.equal(pattern("Apple Fest Saturday and Sunday"), null);
  });

  test("doesn't treat names or one-off days as repeats", () => {
    assert.equal(pattern("The Daily Sun meeting Friday"), null);
    assert.equal(pattern("A weekly newsletter"), null);
    assert.equal(pattern("Join us Tuesday"), null);
    assert.equal(pattern("Suns game tonight"), null);
    assert.equal(pattern("SATs prep"), null);
  });

  test("reads an end date or a length", () => {
    assert.equal(findRecurrence("every Tuesday until Dec 10", NOW).until, "2026-12-10");
    assert.equal(findRecurrence("Mon through Fri, 9am", NOW).until, "");
    assert.deepEqual(findRecurrence("Tuesdays for 6 weeks", NOW).span, { count: 6, unit: "week" });
    assert.equal(findRecurrence("Sundays at 9am through November", NOW).until, "2026-11-30");
  });
});

describe("dates for repeating events", () => {
  test("moves the start to the first matching day", () => {
    const tuesdays = findRecurrence("every Tuesday", NOW);
    assert.equal(firstOccurrenceOnOrAfter(tuesdays, "2026-10-04"), "2026-10-06");
    const firstFriday = findRecurrence("first Friday of the month", NOW);
    assert.equal(firstOccurrenceOnOrAfter(firstFriday, "2026-10-04"), "2026-11-06");
    const lastMonday = findRecurrence("last Monday of every month", NOW);
    assert.equal(firstOccurrenceOnOrAfter(lastMonday, "2026-10-04"), "2026-10-26");
  });

  test("turns 'for N weeks' into an end date", () => {
    const rule = finishRule(findRecurrence("Tuesdays for 6 weeks", NOW), "2026-10-06");
    assert.equal(rule.until, "2026-11-16");
    assert.equal("span" in rule, false);
  });

  test("removes the repeat's end from text", () => {
    assert.equal(withoutRepeatEnd("Yoga every Tue until Dec 1 at 7pm").replace(/\s+/g, " "), "Yoga every Tue at 7pm");
  });
});

describe("describeRecurrence and menu options", () => {
  const rule = (freq, interval = 1, byDay = []) => ({ freq, interval, byDay, until: "" });

  test("describes rules in plain English", () => {
    assert.equal(describeRecurrence(rule("DAILY"), "2026-10-16"), "Daily");
    assert.equal(describeRecurrence(rule("WEEKLY"), "2026-10-16"), "Weekly on Friday");
    assert.equal(describeRecurrence(rule("WEEKLY", 1, ["TU", "TH"]), "2026-10-16"), "Weekly on Tue, Thu");
    assert.equal(
      describeRecurrence(rule("WEEKLY", 1, ["MO", "TU", "WE", "TH", "FR"]), "2026-10-16"),
      "Every weekday (Mon–Fri)"
    );
    assert.equal(describeRecurrence(rule("WEEKLY", 2, ["WE"]), "2026-10-14"), "Every 2 weeks on Wednesday");
    assert.equal(describeRecurrence(rule("MONTHLY", 1, ["3FR"]), "2026-10-16"), "Monthly on the third Friday");
    assert.equal(describeRecurrence(rule("MONTHLY"), "2026-10-16"), "Monthly on day 16");
    assert.equal(describeRecurrence(rule("YEARLY"), "2026-10-16"), "Yearly on Oct 16");
  });

  test("offers choices based on the start date", () => {
    const labels = recurrenceOptions("2026-10-16").map((option) => option.label);
    assert.deepEqual(labels, [
      "Doesn't repeat",
      "Daily",
      "Weekly on Friday",
      "Every weekday (Mon–Fri)",
      "Every 2 weeks on Friday",
      "Monthly on day 16",
      "Monthly on the third Friday",
      "Yearly on Oct 16",
    ]);
  });

  test("keeps a parsed pattern that isn't a preset", () => {
    const labels = recurrenceOptions("2026-10-06", rule("WEEKLY", 1, ["TU", "TH"])).map((option) => option.label);
    assert.equal(labels[1], "Weekly on Tue, Thu");
  });

  test("groups rules by shape regardless of weekday", () => {
    assert.equal(kindOf(rule("WEEKLY", 1, ["TU"])), kindOf(rule("WEEKLY", 1, ["WE"])));
    assert.notEqual(kindOf(rule("WEEKLY", 1, ["TU", "TH"])), kindOf(rule("WEEKLY", 1, ["TU"])));
    assert.equal(kindOf(null), "none");
  });
});

describe("validateRecurrence", () => {
  const weekly = { freq: "WEEKLY", interval: 1, byDay: ["TU"], until: "" };

  test("accepts good rules and no rule", () => {
    assert.deepEqual(validateRecurrence(null, "2026-10-06"), []);
    assert.deepEqual(validateRecurrence(weekly, "2026-10-06"), []);
  });

  test("rejects an end before the start and malformed rules", () => {
    assert.deepEqual(validateRecurrence({ ...weekly, until: "2026-10-01" }, "2026-10-06"), [
      "The repeat end date is before the event starts.",
    ]);
    assert.deepEqual(validateRecurrence({ ...weekly, freq: "HOURLY" }, "2026-10-06"), ["Pick how the event repeats."]);
    assert.deepEqual(validateRecurrence({ ...weekly, byDay: ["XX"] }, "2026-10-06"), ["Pick how the event repeats."]);
  });
});

describe("toRRule", () => {
  test("builds Google's recur value", () => {
    const rule = { freq: "WEEKLY", interval: 2, byDay: ["TU", "TH"], until: "" };
    assert.equal(
      toRRule(rule, { date: "2026-10-06", allDay: false, timeZone: "UTC" }),
      "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH"
    );
  });

  test("fills in the start's weekday for plain weekly rules", () => {
    const rule = { freq: "WEEKLY", interval: 1, byDay: [], until: "" };
    assert.equal(toRRule(rule, { date: "2026-10-16", allDay: true }), "RRULE:FREQ=WEEKLY;BYDAY=FR");
  });

  test("ends on the last second of the end date in the event's zone", () => {
    const rule = { freq: "DAILY", interval: 1, byDay: [], until: "2026-12-10" };
    assert.equal(
      toRRule(rule, { date: "2026-10-06", allDay: false, timeZone: "America/New_York" }),
      "RRULE:FREQ=DAILY;UNTIL=20261211T045959Z"
    );
    assert.equal(toRRule(rule, { date: "2026-10-06", allDay: true }), "RRULE:FREQ=DAILY;UNTIL=20261210");
  });
});
