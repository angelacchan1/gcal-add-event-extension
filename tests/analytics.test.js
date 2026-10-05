const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  createRecord,
  summarize,
  buildSampleRecords,
  toCsv,
  timeOfDayBucket,
  findDuplicate,
} = require("../src/lib/analytics.js");
const { createAnalyticsStore, MAX_RECORDS } = require("../src/lib/analytics-store.js");

const NOW = new Date(2026, 9, 4, 12, 0);
const daysAgo = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

/** Minimal stand-in for chrome.storage.local. */
function fakeStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
  };
}

const record = (overrides) => ({
  id: Math.random().toString(36),
  createdAt: daysAgo(0),
  title: "Event",
  category: "other",
  source: "screenshot",
  eventDate: "2026-10-10",
  startTime: "10:00",
  site: "example.com",
  ...overrides,
});

describe("createRecord", () => {
  test("keeps only safe, known values", () => {
    const created = createRecord(
      { title: "  Yoga  ", category: "fitness", date: "2026-10-05", startTime: "07:30", allDay: false },
      { source: "highlight", pageUrl: "https://www.instagram.com/p/123?utm=x" },
      NOW
    );
    assert.equal(created.title, "Yoga");
    assert.equal(created.category, "fitness");
    assert.equal(created.source, "highlight");
    assert.equal(created.startTime, "07:30");
    assert.equal(created.site, "instagram.com");
    assert.equal(created.createdAt, NOW.toISOString());
  });

  test("coerces unexpected input to defaults", () => {
    const created = createRecord(
      { title: "x".repeat(200), category: "hacked", date: "not a date", startTime: "7pm", allDay: false },
      { source: "evil", pageUrl: "::::" },
      NOW
    );
    assert.equal(created.title.length, 80);
    assert.equal(created.category, "other");
    assert.equal(created.source, "screenshot");
    assert.equal(created.eventDate, "2026-10-04");
    assert.equal(created.startTime, null);
    assert.equal(created.site, "unknown");
  });

  test("all-day events have no start time", () => {
    const created = createRecord(
      { title: "A", category: "other", date: "2026-10-05", startTime: "09:00", allDay: true },
      { source: "screenshot" },
      NOW
    );
    assert.equal(created.startTime, null);
  });
});

describe("timeOfDayBucket", () => {
  test("buckets by start time", () => {
    assert.equal(timeOfDayBucket("11:59"), "morning");
    assert.equal(timeOfDayBucket("12:00"), "afternoon");
    assert.equal(timeOfDayBucket("17:00"), "evening");
    assert.equal(timeOfDayBucket("21:30"), "night");
    assert.equal(timeOfDayBucket(null), "all-day");
  });
});

describe("summarize", () => {
  const records = [
    record({ category: "fitness", createdAt: daysAgo(0), site: "a.com" }),
    record({ category: "fitness", createdAt: daysAgo(1), source: "highlight", site: "a.com" }),
    record({ category: "social", createdAt: daysAgo(2), startTime: "19:00", site: "b.com" }),
    record({ category: "work", createdAt: daysAgo(9), startTime: null, site: "c.com" }),
  ];
  const summary = summarize(records, { now: NOW, days: 14 });

  test("counts totals and week-over-week", () => {
    assert.equal(summary.total, 4);
    assert.equal(summary.thisWeek, 3);
    assert.equal(summary.lastWeek, 1);
  });

  test("breaks down by category in fixed order, including zeros", () => {
    assert.deepEqual(
      summary.byCategory.map((category) => [category.id, category.count]),
      [
        ["fitness", 2],
        ["before-lunch", 0],
        ["academic", 0],
        ["social", 1],
        ["work", 1],
        ["other", 0],
      ]
    );
    assert.equal(summary.topCategory.id, "fitness");
  });

  test("builds a daily series ending today", () => {
    assert.equal(summary.byDay.length, 14);
    assert.deepEqual(summary.byDay.at(-1), { day: "2026-10-04", count: 1 });
    assert.equal(
      summary.byDay.reduce((sum, day) => sum + day.count, 0),
      4
    );
  });

  test("breaks down by time of day, source, and site", () => {
    const bucket = (id) => summary.byTimeOfDay.find((entry) => entry.id === id).count;
    assert.equal(bucket("morning"), 2);
    assert.equal(bucket("evening"), 1);
    assert.equal(bucket("all-day"), 1);
    assert.deepEqual(summary.bySource, [
      { source: "screenshot", count: 3 },
      { source: "highlight", count: 1 },
    ]);
    assert.deepEqual(summary.topSites[0], { site: "a.com", count: 2 });
  });

  test("handles no data", () => {
    const empty = summarize([], { now: NOW });
    assert.equal(empty.total, 0);
    assert.equal(empty.topCategory, null);
  });
});

describe("buildSampleRecords", () => {
  test("creates 10 sample events within the last two weeks", () => {
    const samples = buildSampleRecords(NOW);
    assert.equal(samples.length, 10);
    assert.ok(samples.every((sample) => sample.sample === true));
    assert.equal(summarize(samples, { now: NOW, days: 14 }).total, 10);
    assert.ok(samples.some((sample) => sample.category === "fitness"));
    assert.ok(samples.some((sample) => sample.category === "before-lunch"));
  });
});

describe("toCsv", () => {
  test("quotes cells and neutralizes formulas", () => {
    const csv = toCsv([record({ title: '=HYPERLINK("x")', category: "fitness" })]);
    const [header, row] = csv.split("\n");
    assert.match(header, /^created_at,title,category/);
    assert.match(row, /"'=HYPERLINK\(""x""\)"/);
    assert.match(row, /"Fitness"/);
  });
});

describe("findDuplicate", () => {
  test("finds an earlier event with the same title and date", () => {
    const records = [
      record({ id: "old", title: "Fall Mixer!", eventDate: "2026-10-16", createdAt: daysAgo(3) }),
      record({ id: "new", title: "fall mixer", eventDate: "2026-10-16", createdAt: daysAgo(1) }),
      record({ id: "other-day", title: "Fall Mixer", eventDate: "2026-10-17" }),
    ];
    assert.equal(findDuplicate(records, { title: "FALL MIXER", date: "2026-10-16" }).id, "new");
    assert.equal(findDuplicate(records, { title: "Spring Mixer", date: "2026-10-16" }), null);
  });

  test("matches titles that were shortened when stored, and ignores samples", () => {
    const long = "A".repeat(100);
    const records = [
      record({ title: `${"A".repeat(79)}…`, eventDate: "2026-10-16" }),
      record({ title: "Morning yoga", eventDate: "2026-10-16", sample: true }),
    ];
    assert.ok(findDuplicate(records, { title: long, date: "2026-10-16" }));
    assert.equal(findDuplicate(records, { title: "Morning yoga", date: "2026-10-16" }), null);
    assert.equal(findDuplicate(records, { title: "", date: "2026-10-16" }), null);
  });
});

describe("analytics store", () => {
  test("adds, dedupes samples, and removes records", async () => {
    const store = createAnalyticsStore(fakeStorage());
    await store.addRecord(record({ id: "real" }));
    await store.addRecords(buildSampleRecords(NOW));
    await store.addRecords(buildSampleRecords(NOW)); // loading samples twice adds nothing
    assert.equal((await store.getRecords()).length, 11);

    await store.removeWhere((entry) => entry.sample === true);
    assert.deepEqual(
      (await store.getRecords()).map((entry) => entry.id),
      ["real"]
    );
  });

  test("caps stored records, dropping the oldest", async () => {
    const storage = fakeStorage();
    const store = createAnalyticsStore(storage);
    await store.addRecords(Array.from({ length: MAX_RECORDS + 3 }, (_, index) => record({ id: String(index) })));
    const stored = await store.getRecords();
    assert.equal(stored.length, MAX_RECORDS);
    assert.equal(stored[0].id, "3");
  });

  test("erases every record", async () => {
    const store = createAnalyticsStore(fakeStorage());
    await store.addRecords(buildSampleRecords(NOW));
    await store.clear();
    assert.deepEqual(await store.getRecords(), []);
  });

  test("returns an empty list for missing or corrupted data", async () => {
    const storage = fakeStorage();
    storage.data.analyticsRecords = "corrupted";
    assert.deepEqual(await createAnalyticsStore(storage).getRecords(), []);
  });
});
