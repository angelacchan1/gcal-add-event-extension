const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const reminders = require("../src/lib/reminders.js");
const preferences = require("../src/lib/calendar-preferences.js");

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

describe("reminders", () => {
  test("exams get a day's and an hour's notice by default", () => {
    const presets = reminders.sanitizePresets(null);
    assert.deepEqual(reminders.remindersFor("academic", presets), [1440, 60]);
    assert.equal(reminders.remindersFor("other", presets), null);
  });

  test("describes reminder lists in words", () => {
    assert.equal(reminders.describe([1440, 60]), "1 day and 1 hour before");
    assert.equal(reminders.describe([10080, 90, 5]), "1 week, 1 hour 30 minutes and 5 minutes before");
    assert.equal(reminders.describe([0]), "At the start");
    assert.equal(reminders.describe([]), "No reminders");
    assert.equal(reminders.describe(null), "Calendar default");
  });

  test("cleans lists: whole minutes, in range, no repeats, largest first, at most 5", () => {
    assert.deepEqual(reminders.sanitizeList([60, 60, -5, 1.5, 50000, 10, 1440, 5, 0, 30]), [1440, 60, 30, 10, 5]);
    assert.equal(reminders.sanitizeList("soon"), null);
  });

  test("keeps a category set to the calendar default, and repairs bad presets", () => {
    const presets = reminders.sanitizePresets({ academic: null, work: "nope", social: [30] });
    assert.equal(presets.academic, null);
    assert.deepEqual(presets.work, [10]);
    assert.deepEqual(presets.social, [30]);
  });

  test("builds the API's reminders field", () => {
    assert.deepEqual(reminders.toResource(null), { useDefault: true });
    assert.deepEqual(reminders.toResource([60]), { useDefault: false, overrides: [{ method: "popup", minutes: 60 }] });
  });
});

describe("calendar preferences", () => {
  test("default to opening a Calendar tab, the main calendar, and conflict checks on", async () => {
    const saved = await preferences.createPreferencesStore(fakeStorage()).get();
    assert.equal(saved.addMode, "tab");
    assert.equal(saved.afterCapture, "card");
    assert.equal(saved.calendarId, "primary");
    assert.equal(saved.colorId, "");
    assert.equal(saved.checkConflicts, true);
    assert.deepEqual(saved.travel, { autoOn: false, minutes: 15 });
  });

  test("saves one-click add with a calendar and color", async () => {
    const storage = fakeStorage();
    const store = preferences.createPreferencesStore(storage);
    const saved = await store.update({ addMode: "direct", calendarId: "team@group.calendar.google.com", colorId: "5" });
    assert.equal(saved.addMode, "direct");
    assert.equal((await store.get()).calendarId, "team@group.calendar.google.com");
    assert.equal(storage.data.calendarPreferences.colorId, "5");
  });

  test("saves what happens after a capture: the card, a Calendar tab, or saving straight away", async () => {
    const store = preferences.createPreferencesStore(fakeStorage());
    for (const choice of /** @type {const} */ (["open", "save", "card"]))
      assert.equal((await store.update({ afterCapture: choice })).afterCapture, choice);
  });

  test("refuses values the settings page never offers", async () => {
    const store = preferences.createPreferencesStore(fakeStorage());
    await assert.rejects(store.update({ addMode: /** @type {any} */ ("fax") }), /Unknown way/);
    await assert.rejects(store.update({ afterCapture: /** @type {any} */ ("print") }), /after a capture/);
    await assert.rejects(store.update({ colorId: "99" }), /Unknown event color/);
    await assert.rejects(store.update({ travel: { autoOn: true, minutes: 7 } }), /travel time/);
  });

  test("repairs bad stored data", () => {
    const clean = preferences.sanitize({
      addMode: "x",
      afterCapture: "x",
      calendarId: "  ",
      colorId: 3,
      travel: { minutes: 999 },
    });
    assert.equal(clean.addMode, "tab");
    assert.equal(clean.afterCapture, "card");
    assert.equal(clean.calendarId, "primary");
    assert.equal(clean.colorId, "");
    assert.equal(clean.travel.minutes, 15);
  });
});
