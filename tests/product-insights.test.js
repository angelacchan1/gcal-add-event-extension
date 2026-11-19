const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const insights = require("../src/lib/product-insights.js");

/** Stats shaped like the usage server's answer. */
const stats = (overrides = {}) => ({
  filters: { days: 30, users: "all", os: "", version: "" },
  needsUpdate: false,
  installs: 40,
  newInstalls: 12,
  activeToday: 6,
  active30: 20,
  activeRange: 20,
  activePrevious: 16,
  dauAverage: 5.5,
  stickiness: 28,
  churn: { base: 10, churned: 2, rate: 20 },
  retention: { cohorts: [{ start: "2026-09-28", size: 10, weeks: [80, 40, null] }], week1: 40, week4: null },
  features: [
    { id: "highlight", users: 14 },
    { id: "screenshot", users: 9 },
    { id: "image", users: 3 },
    { id: "text", users: 6 },
    { id: "syllabus", users: 2 },
    { id: "oneClick", users: 5 },
    { id: "share", users: 1 },
  ],
  funnel: [
    { id: "installed", users: 12 },
    { id: "tried", users: 10 },
    { id: "added", users: 8 },
    { id: "returned", users: 5 },
    { id: "oneClick", users: 2 },
  ],
  byDay: [
    { day: "2026-10-06", users: 5 },
    { day: "2026-10-07", users: 6 },
  ],
  ...overrides,
});

describe("headline", () => {
  test("says how many people used it and how that changed", () => {
    assert.equal(insights.headline(stats()), "20 people used it in the last 30 days, up 25% from the 30 days before.");
    assert.equal(
      insights.headline(stats({ activeRange: 8, activePrevious: 10, filters: { days: 7 } })),
      "8 people used it in the last 7 days, down 20% from the 7 days before."
    );
    assert.equal(
      insights.headline(stats({ activeRange: 1, activePrevious: 0 })),
      "1 person used it in the last 30 days."
    );
  });

  test("makes no comparison when the server has no previous period (90 days)", () => {
    const quarter = stats({ activeRange: 40, activePrevious: null, filters: { days: 90 } });
    assert.equal(insights.headline(quarter), "40 people used it in the last 90 days.");
    assert.ok(!insights.alerts(quarter).some((alert) => /versus the previous/.test(alert.text)));
  });

  test("handles the empty states", () => {
    assert.match(insights.headline(stats({ installs: 0, activeRange: 0 })), /No installs yet/);
    assert.equal(insights.headline(stats({ activeRange: 0 })), "Nobody used it in the last 30 days.");
  });
});

describe("alerts", () => {
  test("a healthy period with a big funnel drop and an unused feature", () => {
    const list = insights.alerts(
      stats({
        funnel: [
          { id: "installed", users: 10 },
          { id: "tried", users: 3 },
        ],
        features: [
          { id: "share", users: 0 },
          { id: "highlight", users: 9 },
        ],
      })
    );
    assert.deepEqual(
      list.map((alert) => alert.level),
      ["good", "info", "info"]
    );
    assert.match(list[1].text, /Biggest drop-off: 70% don't reach “Used the extension”/);
    assert.match(list[2].text, /Nobody used Share/);
  });

  test("warns about falling users, high churn, weak retention, and a missing database update", () => {
    const list = insights.alerts(
      stats({
        needsUpdate: true,
        activeRange: 6,
        activePrevious: 12,
        churn: { base: 10, churned: 5, rate: 50 },
        retention: { cohorts: [{ start: "x", size: 10, weeks: [] }], week1: 10 },
      })
    );
    assert.deepEqual(
      list.slice(0, 4).map((alert) => alert.level),
      ["warn", "warn", "warn", "warn"]
    );
    assert.match(list[0].text, /database update/);
    assert.match(list[1].text, /fell 50%/);
    assert.match(list[2].text, /50% churn: 5 of 10/);
    assert.match(list[3].text, /Only 10%/);
  });

  test("stays quiet when there are too few people for percentages to mean much", () => {
    const list = insights.alerts(
      stats({ activeRange: 1, activePrevious: 3, churn: { base: 2, churned: 2, rate: 100 }, funnel: [], features: [] })
    );
    assert.deepEqual(list, []);
  });
});

describe("numbers for the screen", () => {
  test("six key numbers, in a fixed order", () => {
    const tiles = insights.kpis(stats());
    assert.deepEqual(
      tiles.map((tile) => `${tile.id}=${tile.value}`),
      ["dau=5.5", "mau=20", "stickiness=28%", "retention=40%", "churn=20%", "installs=40"]
    );
    assert.deepEqual(tiles[0].series, [5, 6]);
    assert.equal(insights.kpis(stats({ stickiness: null })).find((tile) => tile.id === "stickiness").value, "—");
  });

  test("feature adoption as shares of active users, most used first", () => {
    const list = insights.adoption(stats());
    assert.deepEqual(list.slice(0, 2), [
      { id: "highlight", label: "Highlight", users: 14, share: 70 },
      { id: "screenshot", label: "Screenshot", users: 9, share: 45 },
    ]);
  });

  test("funnel steps with their share of installs and drop from the step before", () => {
    assert.deepEqual(
      insights.funnelSteps(stats()).map((step) => [step.label, step.share, step.drop]),
      [
        ["Installed", 100, null],
        ["Used the extension", 83, 17],
        ["Opened or saved an event", 67, 20],
        ["Came back another day", 42, 38],
        ["Used one-click add", 17, 60],
      ]
    );
  });
});
