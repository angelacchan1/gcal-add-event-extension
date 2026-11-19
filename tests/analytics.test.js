const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const analytics = require("../src/lib/analytics.js");
const { createRecord, sanitizeRecord, summarize, buildSampleRecords, toCsv } = analytics;
const { createAnalyticsStore, MAX_RECORDS } = require("../src/lib/analytics-store.js");

const NOW = new Date(2026, 9, 4, 12, 0); // Sunday, October 4, 2026
const daysAgo = (days) => {
  const date = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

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
  id: Math.random().toString(36).slice(2),
  addedOn: daysAgo(0),
  eventDate: "2026-10-10",
  category: "other",
  inputType: "screenshot",
  ...overrides,
});

describe("createRecord", () => {
  test("keeps only the day added, event date, category, and capture type", () => {
    const created = createRecord(
      {
        title: "Secret meeting",
        category: "fitness",
        date: "2026-10-05",
        startTime: "07:30",
        location: "Room 1",
        details: "private notes",
      },
      { inputType: "text" },
      NOW
    );
    assert.deepEqual(Object.keys(created).sort(), ["addedOn", "category", "eventDate", "id", "inputType"]);
    assert.equal(created.addedOn, "2026-10-04");
    assert.equal(created.eventDate, "2026-10-05");
    assert.equal(created.category, "fitness");
    assert.equal(created.inputType, "text");
    assert.doesNotMatch(JSON.stringify(created), /Secret|Room|private|07:30/);
  });

  test("coerces unexpected input to safe defaults", () => {
    const created = createRecord({ category: "hacker", date: "2026-02-31" }, { inputType: "evil" }, NOW);
    assert.equal(created.category, "other");
    assert.equal(created.inputType, "text");
    assert.equal(created.eventDate, "2026-10-04");
  });

  test("preserves calendar-file attribution through storage validation", () => {
    const created = createRecord({ date: "2026-10-05" }, { inputType: "calendar-file" }, NOW);
    assert.equal(created.inputType, "calendar-file");
    assert.equal(sanitizeRecord(created).inputType, "calendar-file");
  });
});

describe("sanitizeRecord", () => {
  test("removes titles, sites, and times from records saved by older versions", () => {
    const old = {
      id: "old-1",
      createdAt: "2026-10-01T12:00:00.000Z",
      title: "Fall Mixer",
      category: "social",
      source: "highlight",
      eventDate: "2026-10-16",
      startTime: "19:00",
      site: "instagram.com",
    };
    const clean = sanitizeRecord(old);
    // The day it was added, on this computer's clock (Oct 1 in the Americas, Oct 2 in New Zealand).
    const added = new Date(old.createdAt);
    const localDay = `${added.getFullYear()}-${String(added.getMonth() + 1).padStart(2, "0")}-${String(added.getDate()).padStart(2, "0")}`;
    assert.deepEqual(clean, {
      id: "old-1",
      addedOn: localDay,
      eventDate: "2026-10-16",
      category: "social",
      inputType: "text",
    });
  });

  test("keeps the sample flag and rejects junk", () => {
    assert.equal(sanitizeRecord(record({ sample: true })).sample, true);
    assert.equal(sanitizeRecord(null), null);
    assert.equal(sanitizeRecord({ addedOn: "yesterday", inputType: "text" }), null);
    assert.equal(sanitizeRecord({ addedOn: "2026-10-01", inputType: "telepathy" }), null);
  });
});

describe("summarize", () => {
  const records = [
    record({ category: "fitness", addedOn: daysAgo(0), eventDate: "2026-10-08" }), // Thursday
    record({ category: "fitness", addedOn: daysAgo(1), inputType: "text", eventDate: "2026-10-15" }), // Thursday
    record({ category: "social", addedOn: daysAgo(2), inputType: "image", eventDate: "2026-10-10" }), // Saturday
    record({ category: "work", addedOn: daysAgo(9), eventDate: "2026-10-05" }), // Monday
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
        ["academic", 0],
        ["social", 1],
        ["work", 1],
        ["other", 0],
      ]
    );
    assert.equal(summary.topCategory.id, "fitness");
  });

  test("builds a daily series of days added, ending today", () => {
    assert.equal(summary.byDay.length, 14);
    assert.deepEqual(summary.byDay.at(-1), { day: "2026-10-04", count: 1 });
    assert.equal(
      summary.byDay.reduce((sum, day) => sum + day.count, 0),
      4
    );
  });

  test("finds the busiest day of the week from the events' dates", () => {
    assert.equal(summary.busiestWeekday.label, "Thursday");
    assert.equal(summary.busiestWeekday.count, 2);
    assert.deepEqual(
      summary.byWeekday.map((weekday) => weekday.short),
      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    );
  });

  test("splits by how events were captured", () => {
    assert.deepEqual(
      summary.byInputType.map(({ inputType, count }) => [inputType, count]),
      [
        ["text", 1],
        ["screenshot", 2],
        ["image", 1],
        ["syllabus", 0],
        ["calendar-file", 0],
      ]
    );
  });

  test("handles no data", () => {
    const empty = summarize([], { now: NOW });
    assert.equal(empty.total, 0);
    assert.equal(empty.topCategory, null);
    assert.equal(empty.busiestWeekday, null);
  });
});

describe("eventCalendar", () => {
  // Monday, October 5, 2026
  const now = new Date(2026, 9, 5, 12);
  const record = (eventDate, addedOn = "2026-10-01") => ({
    id: eventDate,
    addedOn,
    eventDate,
    category: "social",
    inputType: "text",
  });

  test("lays out whole weeks, Monday first, from the start of the range", () => {
    const { weeks } = analytics.eventCalendar([], { now, days: 14 });
    // The range starts Tue, Sep 22, so the grid starts Mon, Sep 21 and ends with today's week.
    assert.equal(weeks[0][0].day, "2026-09-21");
    assert.equal(weeks.at(-1)[6].day, "2026-10-11");
    assert.ok(weeks.every((week) => week.length === 7));
    assert.equal(weeks[0][0].inRange, false);
    assert.equal(weeks[0][1].inRange, true);
  });

  test("counts events on their own dates and marks today", () => {
    const { weeks, max } = analytics.eventCalendar([record("2026-10-06"), record("2026-10-06"), record("2026-10-09")], {
      now,
      days: 7,
    });
    const cells = weeks.flat();
    assert.equal(cells.find((cell) => cell.day === "2026-10-06").count, 2);
    assert.equal(cells.find((cell) => cell.day === "2026-10-09").count, 1);
    assert.equal(cells.find((cell) => cell.isToday).day, "2026-10-05");
    assert.equal(max, 2);
  });

  test("extends to the latest event, up to the week limit", () => {
    const { weeks } = analytics.eventCalendar([record("2026-10-20")], { now, days: 7 });
    assert.ok(weeks.at(-1).some((cell) => cell.day === "2026-10-20"));
    const far = analytics.eventCalendar([record("2027-06-01")], { now, days: 7 });
    assert.equal(far.weeks.length, analytics.MAX_CALENDAR_WEEKS);
    assert.equal(far.outside, 1);
  });

  test("counts events before the grid as outside", () => {
    const { outside, max } = analytics.eventCalendar([record("2026-01-01")], { now, days: 7 });
    assert.equal(outside, 1);
    assert.equal(max, 0);
  });
});

describe("streaks", () => {
  const now = new Date(2026, 9, 5, 12); // Mon, Oct 5, 2026
  const added = (...days) =>
    days.map((addedOn, index) => ({
      id: String(index),
      addedOn,
      eventDate: addedOn,
      category: "work",
      inputType: "text",
    }));

  test("counts days in a row up to today", () => {
    const result = analytics.streaks(added("2026-10-03", "2026-10-04", "2026-10-05", "2026-10-05"), { now });
    assert.deepEqual(result, { current: 3, best: 3, addedToday: true, activeDays: 3 });
  });

  test("a streak isn't broken until the day is over", () => {
    const result = analytics.streaks(added("2026-10-03", "2026-10-04"), { now });
    assert.equal(result.current, 2);
    assert.equal(result.addedToday, false);
  });

  test("a missed day ends the streak; the best run is kept", () => {
    const result = analytics.streaks(added("2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04", "2026-10-02"), {
      now,
    });
    assert.equal(result.current, 0);
    assert.equal(result.best, 4);
  });

  test("runs across a month end", () => {
    assert.equal(analytics.streaks(added("2026-09-30", "2026-10-01"), { now: new Date(2026, 9, 1, 9) }).current, 2);
  });

  test("sample data has a streak to show", () => {
    assert.equal(analytics.streaks(buildSampleRecords(now), { now }).current, 5);
  });

  test("no records, no streak", () => {
    assert.deepEqual(analytics.streaks([], { now }), { current: 0, best: 0, addedToday: false, activeDays: 0 });
  });
});

describe("upcoming", () => {
  const now = new Date(2026, 9, 5, 12);
  const on = (eventDate) => ({ id: eventDate, addedOn: "2026-10-01", eventDate, category: "work", inputType: "text" });

  test("events dated from today through the next week, soonest first", () => {
    const result = analytics.upcoming([on("2026-10-11"), on("2026-10-04"), on("2026-10-05"), on("2026-10-12")], {
      now,
    });
    assert.deepEqual(
      result.map((record) => record.eventDate),
      ["2026-10-05", "2026-10-11"]
    );
  });
});

describe("buildSampleRecords", () => {
  test("creates the 10 sample events within the last two weeks, without titles", () => {
    const samples = buildSampleRecords(NOW);
    assert.equal(samples.length, 10);
    assert.ok(samples.every((sample) => sample.sample === true && !("title" in sample)));
    assert.equal(summarize(samples, { now: NOW, days: 14 }).total, 10);
    assert.ok(samples.some((sample) => sample.category === "fitness"));
    assert.ok(samples.every((sample) => sample.category !== "before-lunch"));
    assert.ok(samples.every((sample) => sanitizeRecord(sample) !== null));
  });
});

describe("toCsv", () => {
  test("exports only the stored fields", () => {
    const csv = toCsv([record({ category: "social", inputType: "image", eventDate: "2026-10-16" })]);
    const [header, row] = csv.split("\n");
    assert.equal(header, "added_on,event_date,category,input_type,sample");
    assert.equal(row, '"2026-10-04","2026-10-16","Social","image","no"');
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

  test("never stores extra fields, even if given them", async () => {
    const storage = fakeStorage();
    await createAnalyticsStore(storage).addRecord({ ...record({ id: "x" }), title: "Leaked title", site: "a.com" });
    assert.doesNotMatch(JSON.stringify(storage.data), /Leaked|a\.com/);
  });

  test("rewrites records saved by older versions without their titles", async () => {
    const storage = fakeStorage();
    storage.data.analyticsRecords = [
      {
        id: "1",
        createdAt: "2026-10-01T12:00:00Z",
        title: "Fall Mixer",
        site: "x.com",
        source: "screenshot",
        category: "social",
      },
    ];
    const store = createAnalyticsStore(storage);
    assert.equal(await store.removeOldFields(), true);
    assert.doesNotMatch(JSON.stringify(storage.data), /Fall Mixer|x\.com/);
    assert.equal(await store.removeOldFields(), false); // nothing left to change
    assert.equal((await store.getRecords())[0].inputType, "screenshot");
  });

  test("caps stored records, dropping the oldest", async () => {
    const store = createAnalyticsStore(fakeStorage());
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

test("a custom category is kept here but counted as Other on the account server", () => {
  const record = createRecord({ date: "2026-10-20", category: "custom:Choir" }, { inputType: "text" }, NOW);
  assert.equal(record.category, "custom:Choir");
  assert.equal(analytics.accountRecord(record).category, "other");
  assert.equal(analytics.accountRecord({ ...record, category: "academic" }).category, "academic");
});

test("future-dated activity does not inflate the trailing seven-day count", () => {
  const result = summarize(
    [
      { id: "now", addedOn: daysAgo(0), eventDate: daysAgo(0), category: "work", inputType: "text" },
      { id: "future", addedOn: daysAgo(-1), eventDate: daysAgo(-1), category: "work", inputType: "text" },
    ],
    { now: NOW }
  );
  assert.equal(result.thisWeek, 1);
});

test("future-dated activity is not counted in the last seven days", () => {
  const result = summarize(
    [
      record({ addedOn: daysAgo(0) }),
      record({ addedOn: daysAgo(-1) }),
      record({ addedOn: daysAgo(6) }),
      record({ addedOn: daysAgo(7) }),
    ],
    { now: NOW }
  );
  assert.equal(result.thisWeek, 2);
  assert.equal(result.lastWeek, 1);
});

test("syllabus uploads retain their capture method through storage, summaries and export", () => {
  const created = createRecord({ date: "2026-10-20", category: "academic" }, { inputType: "syllabus" }, NOW);
  assert.equal(sanitizeRecord(created).inputType, "syllabus");
  const summary = summarize([created], { now: NOW });
  const method = summary.byInputType.find((entry) => entry.inputType === "syllabus");
  assert.equal(method.count, 1);
  assert.equal(method.label, "Syllabus upload");
  assert.match(toCsv([created]), /syllabus/);
});

test("retired Before lunch records remain counted under Other", () => {
  const restored = sanitizeRecord(record({ category: "before-lunch" }));
  assert.equal(restored.category, "other");
  const result = summarize([restored], { now: NOW });
  assert.equal(result.total, 1);
  assert.equal(result.byCategory.find((entry) => entry.id === "other").count, 1);
});
