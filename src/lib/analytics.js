/**
 * Analytics records and the math behind the admin dashboard.
 *
 * Privacy rule: a record holds only the day it was added, the event's date,
 * its category, and how it was captured. Never the title, the page text, the
 * site, the time, or a screenshot.
 *
 * Pure functions with an injectable clock, so every number is unit tested.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./categories.js")} */
  const categories = typeof require === "function" ? require("./categories.js") : global.SnapCal.categories;

  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

  /** How an event was captured. */
  const INPUT_TYPES = Object.freeze(["text", "screenshot", "image", "syllabus", "calendar-file"]);
  const INPUT_TYPE_LABELS = Object.freeze({
    text: "Highlighted text",
    screenshot: "Screenshot",
    image: "Pasted image",
    syllabus: "Syllabus upload",
    "calendar-file": "Calendar file",
  });
  // Records saved before version 0.5 used `source` with these values.
  const LEGACY_SOURCES = Object.freeze({ highlight: "text", screenshot: "screenshot" });

  // Monday first, like a week view.
  const WEEKDAYS = Object.freeze([
    { index: 1, label: "Monday", short: "Mon" },
    { index: 2, label: "Tuesday", short: "Tue" },
    { index: 3, label: "Wednesday", short: "Wed" },
    { index: 4, label: "Thursday", short: "Thu" },
    { index: 5, label: "Friday", short: "Fri" },
    { index: 6, label: "Saturday", short: "Sat" },
    { index: 0, label: "Sunday", short: "Sun" },
  ]);

  /** @param {Date} date */
  const isoDay = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  /** @param {string} day YYYY-MM-DD, read as a local date */
  const parseDay = (day) => {
    const [year, month, date] = day.split("-").map(Number);
    return new Date(year, month - 1, date);
  };

  /** @param {unknown} value */
  const isRealDay = (value) => typeof value === "string" && ISO_DAY.test(value) && isoDay(parseDay(value)) === value;

  function createId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /**
   * Builds a record from what the event card submitted. Anything unexpected
   * becomes a safe default instead of being stored as-is.
   *
   * @param {{ category?: string, date?: string }} event
   * @param {{ inputType?: string }} meta
   * @param {Date} [now]
   * @returns {EventRecord}
   */
  function createRecord(event, { inputType }, now = new Date()) {
    const today = isoDay(now);
    return {
      id: createId(),
      addedOn: today,
      eventDate: isRealDay(event?.date) ? event.date : today,
      category: categories.isValidCategory(event?.category) ? event.category : categories.DEFAULT_CATEGORY_ID,
      inputType: INPUT_TYPES.includes(inputType) ? /** @type {InputType} */ (inputType) : "text",
    };
  }

  /**
   * The copy of a record kept with the Google account. The server knows only the built-in categories, and
   * a custom category's name stays on this computer, so it's counted as "Other" there.
   * @param {EventRecord} record
   * @returns {EventRecord}
   */
  function accountRecord(record) {
    return String(record.category).startsWith("custom:")
      ? { ...record, category: categories.DEFAULT_CATEGORY_ID }
      : record;
  }

  /**
   * Keeps only the allowed fields of a stored record, converting records saved
   * by older versions (which also held titles, sites, and times). Returns null
   * for anything that can't be a record.
   *
   * @param {unknown} raw
   * @returns {EventRecord|null}
   */
  function sanitizeRecord(raw) {
    if (!raw || typeof raw !== "object") return null;
    const value = /** @type {Record<string, any>} */ (raw);
    let addedOn = value.addedOn;
    if (!isRealDay(addedOn) && typeof value.createdAt === "string" && !Number.isNaN(Date.parse(value.createdAt))) {
      addedOn = isoDay(new Date(value.createdAt));
    }
    if (!isRealDay(addedOn)) return null;

    const inputType = INPUT_TYPES.includes(value.inputType) ? value.inputType : LEGACY_SOURCES[value.source];
    if (!inputType) return null;

    /** @type {EventRecord} */
    const record = {
      id: typeof value.id === "string" && value.id ? value.id.slice(0, 64) : createId(),
      addedOn,
      eventDate: isRealDay(value.eventDate) ? value.eventDate : addedOn,
      category: categories.isValidCategory(value.category) ? value.category : categories.DEFAULT_CATEGORY_ID,
      inputType,
    };
    if (value.sample === true) record.sample = true;
    return record;
  }

  /**
   * @template T
   * @param {T[]} items
   * @param {(item: T) => string|number} keyOf
   * @returns {Map<string|number, number>}
   */
  function countBy(items, keyOf) {
    const counts = new Map();
    for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
    return counts;
  }

  /**
   * Everything the dashboard displays, computed in one pass over the records.
   *
   * @param {EventRecord[]} records
   * @param {Object} [options]
   * @param {Date} [options.now]
   * @param {number} [options.days] length of the daily trend window
   */
  function summarize(records, { now = new Date(), days = 14 } = {}) {
    const today = parseDay(isoDay(now));
    // Calendar arithmetic (not 24-hour steps), so weeks with a daylight-saving change still line up.
    const daysBefore = (count) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - count));
    const dayKeys = Array.from({ length: days }, (_, index) => daysBefore(days - 1 - index));
    const perDay = countBy(records, (record) => record.addedOn);
    const weekAgo = daysBefore(6);
    const twoWeeksAgo = daysBefore(13);
    const thisWeek = records.filter((record) => record.addedOn >= weekAgo && record.addedOn <= isoDay(now)).length;
    const lastWeek = records.filter((record) => record.addedOn >= twoWeeksAgo && record.addedOn < weekAgo).length;

    const perCategory = countBy(records, (record) => record.category);
    const customCategories = [...perCategory.keys()]
      .map(String)
      .filter((id) => id.startsWith("custom:") && categories.isValidCategory(id))
      .map((id) => ({ id, label: categories.categoryLabel(id) }));
    const byCategory = [...categories.CATEGORIES, ...customCategories].map((category) => ({
      id: category.id,
      label: category.label,
      count: perCategory.get(category.id) ?? 0,
    }));
    const topCategory = [...byCategory].sort((a, b) => b.count - a.count)[0];

    // "Busiest day" is the weekday the user's events fall on most, from the events' own dates.
    const perWeekday = countBy(records, (record) => parseDay(record.eventDate).getDay());
    const byWeekday = WEEKDAYS.map((weekday) => ({ ...weekday, count: perWeekday.get(weekday.index) ?? 0 }));
    const busiest = [...byWeekday].sort((a, b) => b.count - a.count)[0];

    const perInputType = countBy(records, (record) => record.inputType);

    return {
      total: records.length,
      thisWeek,
      lastWeek,
      topCategory: topCategory && topCategory.count > 0 ? topCategory : null,
      byCategory,
      byDay: dayKeys.map((day) => ({ day, count: perDay.get(day) ?? 0 })),
      byWeekday,
      busiestWeekday: busiest && busiest.count > 0 ? busiest : null,
      byInputType: INPUT_TYPES.map((inputType) => ({
        inputType,
        label: INPUT_TYPE_LABELS[inputType],
        count: perInputType.get(inputType) ?? 0,
      })),
    };
  }

  // The calendar shows at most this many weeks, so a far-off event can't stretch it.
  const MAX_CALENDAR_WEEKS = 8;

  /**
   * A Monday-first calendar of when events happen (their own dates, not the
   * day they were added), in whole weeks: from the start of the range through
   * the latest event date or today, whichever is later, up to
   * MAX_CALENDAR_WEEKS weeks.
   *
   * @param {EventRecord[]} records
   * @param {Object} [options]
   * @param {Date} [options.now]
   * @param {number} [options.days] length of the range
   * @returns {{ weeks: Array<Array<{ day: string, count: number, isToday: boolean, inRange: boolean }>>, max: number, outside: number }}
   *   `outside` counts events whose date falls outside the grid
   */
  function eventCalendar(records, { now = new Date(), days = 14 } = {}) {
    const today = parseDay(isoDay(now));
    const todayKey = isoDay(today);
    const rangeStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
    const rangeStartKey = isoDay(rangeStart);
    const lastKey = records.reduce(
      (latest, record) => (record.eventDate > latest ? record.eventDate : latest),
      todayKey
    );
    const mondayOffset = (rangeStart.getDay() + 6) % 7;
    const perDay = countBy(records, (record) => record.eventDate);

    const weeks = [];
    for (let week = 0; week < MAX_CALENDAR_WEEKS; week += 1) {
      const cells = Array.from({ length: 7 }, (_, weekday) => {
        const date = new Date(
          rangeStart.getFullYear(),
          rangeStart.getMonth(),
          rangeStart.getDate() - mondayOffset + week * 7 + weekday
        );
        const day = isoDay(date);
        return { day, count: perDay.get(day) ?? 0, isToday: day === todayKey, inRange: day >= rangeStartKey };
      });
      weeks.push(cells);
      if (cells[6].day >= lastKey) break;
    }

    const shown = weeks.flat().reduce((sum, cell) => sum + cell.count, 0);
    return {
      weeks,
      max: Math.max(0, ...weeks.flat().map((cell) => cell.count)),
      outside: records.length - shown,
    };
  }

  /**
   * Adding streaks: runs of days in a row on which at least one event was
   * added. The current streak counts back from today, or from yesterday when
   * nothing has been added yet today (the day isn't over, so the streak isn't broken).
   *
   * @param {EventRecord[]} records
   * @param {{ now?: Date }} [options]
   * @returns {{ current: number, best: number, addedToday: boolean, activeDays: number }}
   */
  function streaks(records, { now = new Date() } = {}) {
    const days = new Set(records.map((record) => record.addedOn).filter(isRealDay));
    const today = parseDay(isoDay(now));
    const dayBefore = (offset) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset));
    const addedToday = days.has(dayBefore(0));

    let current = 0;
    for (let offset = addedToday ? 0 : 1; days.has(dayBefore(offset)); offset += 1) current += 1;

    const nextDay = (day) => {
      const date = parseDay(day);
      return isoDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
    };
    let best = 0;
    let run = 0;
    let previous = "";
    for (const day of [...days].sort()) {
      run = previous && day === nextDay(previous) ? run + 1 : 1;
      best = Math.max(best, run);
      previous = day;
    }
    return { current, best: Math.max(best, current), addedToday, activeDays: days.size };
  }

  /**
   * Events whose own date falls within the next `days` days (today included), soonest first.
   *
   * @param {EventRecord[]} records
   * @param {{ now?: Date, days?: number }} [options]
   * @returns {EventRecord[]}
   */
  function upcoming(records, { now = new Date(), days = 7 } = {}) {
    const today = parseDay(isoDay(now));
    const from = isoDay(today);
    const to = isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days - 1));
    return records
      .filter((record) => record.eventDate >= from && record.eventDate <= to)
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  }

  /**
   * The ten demo events (the user's examples), spread over the last two weeks
   * so the dashboard can be previewed. Titles are here only to describe each
   * sample; like real records, the samples don't store them.
   */
  const SAMPLE_EVENTS = Object.freeze([
    { title: "Morning yoga", category: "fitness", inputType: "screenshot", daysAgo: 0 },
    { title: "Coffee chat with advisor", category: "social", inputType: "text", daysAgo: 1 },
    { title: "CS 4780 lecture", category: "academic", inputType: "screenshot", daysAgo: 1 },
    { title: "Spin class", category: "fitness", inputType: "screenshot", daysAgo: 2 },
    { title: "Club fall mixer", category: "social", inputType: "text", daysAgo: 3 },
    { title: "Team standup", category: "work", inputType: "text", daysAgo: 4 },
    { title: "Brunch with roommates", category: "social", inputType: "screenshot", daysAgo: 6 },
    { title: "Midterm review session", category: "academic", inputType: "text", daysAgo: 8 },
    { title: "5K fun run", category: "fitness", inputType: "screenshot", daysAgo: 10 },
    { title: "Career fair", category: "other", inputType: "image", daysAgo: 12 },
  ]);

  /**
   * @param {Date} [now]
   * @returns {EventRecord[]} marked `sample: true` for easy removal
   */
  function buildSampleRecords(now = new Date()) {
    const today = parseDay(isoDay(now));
    return SAMPLE_EVENTS.map(({ category, inputType, daysAgo }, index) => {
      /** @type {EventRecord} */
      const sample = {
        id: `sample-${index + 1}`,
        addedOn: "",
        eventDate: "",
        category,
        inputType: /** @type {InputType} */ (inputType),
        sample: true,
      };
      const added = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
      const eventDay = new Date(added.getFullYear(), added.getMonth(), added.getDate() + 3 + (index % 3));
      return { ...sample, addedOn: isoDay(added), eventDate: isoDay(eventDay) };
    });
  }

  /**
   * Quotes a CSV cell and neutralizes spreadsheet formula injection
   * (cells starting with = + - @ are prefixed with an apostrophe).
   * @param {unknown} value
   */
  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  /**
   * @param {EventRecord[]} records
   * @returns {string}
   */
  function toCsv(records) {
    const header = ["added_on", "event_date", "category", "input_type", "sample"];
    const rows = records.map((record) =>
      [
        record.addedOn,
        record.eventDate,
        categories.categoryLabel(record.category),
        record.inputType,
        record.sample ? "yes" : "no",
      ]
        .map(csvCell)
        .join(",")
    );
    return [header.join(","), ...rows].join("\n");
  }

  const api = {
    INPUT_TYPES,
    INPUT_TYPE_LABELS,
    WEEKDAYS,
    SAMPLE_EVENTS,
    createRecord,
    accountRecord,
    sanitizeRecord,
    summarize,
    eventCalendar,
    MAX_CALENDAR_WEEKS,
    streaks,
    upcoming,
    buildSampleRecords,
    toCsv,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).analytics = api;
})(globalThis);
