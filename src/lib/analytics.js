/**
 * Analytics records and the math behind the dashboard.
 * Pure functions with an injectable clock, so every number is unit tested.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./categories.js")} */
  const categories = typeof require === "function" ? require("./categories.js") : global.SnapCal.categories;

  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const MAX_TITLE_LENGTH = 80;
  const SOURCES = Object.freeze(["screenshot", "highlight"]);

  const TIME_OF_DAY_BUCKETS = Object.freeze([
    { id: "morning", label: "Morning", range: "before 12pm" },
    { id: "afternoon", label: "Afternoon", range: "12–5pm" },
    { id: "evening", label: "Evening", range: "5–9pm" },
    { id: "night", label: "Night", range: "after 9pm" },
    { id: "all-day", label: "All day", range: "no time" },
  ]);

  /**
   * One row per event a user sent to Google Calendar.
   * Stores only what the dashboard shows: no captured page text or screenshots.
   *
   * @typedef {Object} EventRecord
   * @property {string} id
   * @property {string} createdAt   ISO timestamp when the user clicked Add
   * @property {string} title       trimmed to 80 characters
   * @property {string} category    category id
   * @property {"screenshot"|"highlight"} source
   * @property {string} eventDate   YYYY-MM-DD
   * @property {string|null} startTime HH:MM, null for all-day
   * @property {string} site        hostname the event came from
   * @property {boolean} [sample]   true for demo data
   */

  /** @param {Date} date */
  const isoDay = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  /** @param {Date} now */
  const startOfDay = (now) => new Date(now.getFullYear(), now.getMonth(), now.getDate());

  /** @param {string|undefined} pageUrl */
  function hostnameOf(pageUrl) {
    try {
      return new URL(pageUrl).hostname.replace(/^www\./, "");
    } catch {
      return "unknown";
    }
  }

  function createId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /**
   * Builds a sanitized record from what the event card submitted.
   * Anything unexpected is coerced to a safe default instead of being stored as-is.
   *
   * @param {{ title: string, category: string, date: string, startTime: string, allDay: boolean }} event
   * @param {{ source: string, pageUrl?: string }} meta
   * @param {Date} [now]
   * @returns {EventRecord}
   */
  function createRecord(event, meta, now = new Date()) {
    const title = String(event.title ?? "").trim();
    return {
      id: createId(),
      createdAt: now.toISOString(),
      title: title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title,
      category: categories.isValidCategory(event.category) ? event.category : categories.DEFAULT_CATEGORY_ID,
      source: SOURCES.includes(meta.source) ? meta.source : "screenshot",
      eventDate: /^\d{4}-\d{2}-\d{2}$/.test(event.date ?? "") ? event.date : isoDay(now),
      startTime: !event.allDay && /^\d{2}:\d{2}$/.test(event.startTime ?? "") ? event.startTime : null,
      site: hostnameOf(meta.pageUrl),
    };
  }

  /**
   * @param {string|null} startTime
   * @returns {string} time-of-day bucket id
   */
  function timeOfDayBucket(startTime) {
    if (!startTime) return "all-day";
    if (startTime < "12:00") return "morning";
    if (startTime < "17:00") return "afternoon";
    if (startTime < "21:00") return "evening";
    return "night";
  }

  /**
   * @template T
   * @param {T[]} items
   * @param {(item: T) => string} keyOf
   * @returns {Map<string, number>}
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
    const today = startOfDay(now);
    const createdDay = (record) => isoDay(new Date(record.createdAt));

    const dayKeys = Array.from({ length: days }, (_, index) =>
      isoDay(new Date(today.getTime() - (days - 1 - index) * MS_PER_DAY))
    );
    const perDay = countBy(records, createdDay);
    const weekAgo = isoDay(new Date(today.getTime() - 6 * MS_PER_DAY));
    const twoWeeksAgo = isoDay(new Date(today.getTime() - 13 * MS_PER_DAY));
    const thisWeek = records.filter((record) => createdDay(record) >= weekAgo).length;
    const lastWeek = records.filter((record) => {
      const day = createdDay(record);
      return day >= twoWeeksAgo && day < weekAgo;
    }).length;

    const perCategory = countBy(records, (record) => record.category);
    const byCategory = categories.CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label,
      count: perCategory.get(category.id) ?? 0,
    }));
    const topCategory = [...byCategory].sort((a, b) => b.count - a.count)[0];

    const perBucket = countBy(records, (record) => timeOfDayBucket(record.startTime));
    const perSource = countBy(records, (record) => record.source);
    const perSite = countBy(records, (record) => record.site);

    return {
      total: records.length,
      thisWeek,
      lastWeek,
      topCategory: topCategory && topCategory.count > 0 ? topCategory : null,
      byCategory,
      byDay: dayKeys.map((day) => ({ day, count: perDay.get(day) ?? 0 })),
      byTimeOfDay: TIME_OF_DAY_BUCKETS.map((bucket) => ({ ...bucket, count: perBucket.get(bucket.id) ?? 0 })),
      bySource: SOURCES.map((source) => ({ source, count: perSource.get(source) ?? 0 })),
      topSites: [...perSite.entries()]
        .map(([site, count]) => ({ site, count }))
        .sort((a, b) => b.count - a.count || a.site.localeCompare(b.site))
        .slice(0, 5),
    };
  }

  /**
   * Ten realistic demo events spread over the last two weeks, so the dashboard
   * can be previewed before real usage. Marked `sample: true` for easy removal.
   *
   * @param {Date} [now]
   * @returns {EventRecord[]}
   */
  function buildSampleRecords(now = new Date()) {
    const samples = [
      ["Morning yoga", "fitness", "screenshot", "07:30", 0, "instagram.com"],
      ["Coffee chat with advisor", "before-lunch", "highlight", "10:00", 1, "mail.google.com"],
      ["CS 4780 lecture", "academic", "screenshot", "11:40", 1, "canvas.cornell.edu"],
      ["Spin class", "fitness", "screenshot", "06:45", 2, "instagram.com"],
      ["Club fall mixer", "social", "highlight", "19:00", 3, "campusgroups.com"],
      ["Team standup", "work", "highlight", "09:15", 4, "slack.com"],
      ["Brunch with roommates", "before-lunch", "screenshot", "11:00", 6, "instagram.com"],
      ["Midterm review session", "academic", "highlight", "18:30", 8, "canvas.cornell.edu"],
      ["5K fun run", "fitness", "screenshot", null, 10, "eventbrite.com"],
      ["Career fair", "other", "highlight", "13:00", 12, "handshake.com"],
    ];
    return samples.map(([title, category, source, startTime, daysAgo, site], index) => {
      const created = new Date(now.getTime() - daysAgo * MS_PER_DAY - index * 60_000);
      const eventDay = new Date(created.getTime() + 3 * MS_PER_DAY);
      return {
        id: `sample-${index + 1}`,
        createdAt: created.toISOString(),
        title,
        category,
        source,
        eventDate: isoDay(eventDay),
        startTime,
        site,
        sample: true,
      };
    });
  }

  /** @param {string} title lower-case letters and digits only, for comparing titles */
  const comparableTitle = (title) =>
    String(title ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  /**
   * Finds an earlier record of the same event (same title and date), so the
   * card can say "You already added this". Sample data doesn't count.
   *
   * @param {EventRecord[]} records
   * @param {{ title: string, date: string }} event
   * @returns {EventRecord|null} the most recent match
   */
  function findDuplicate(records, event) {
    const title = comparableTitle(event?.title);
    if (!title || !event.date) return null;
    const matches = records.filter((record) => {
      if (record.sample || record.eventDate !== event.date) return false;
      // Stored titles are cut at 80 characters and end with "…" when shortened.
      const truncated = String(record.title ?? "").endsWith("…");
      const stored = comparableTitle(String(record.title ?? "").replace(/…$/, ""));
      return stored === title || (truncated && stored.length > 0 && title.startsWith(stored));
    });
    return matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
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
    const header = ["created_at", "title", "category", "source", "event_date", "start_time", "site"];
    const rows = records.map((record) =>
      [
        record.createdAt,
        record.title,
        categories.categoryLabel(record.category),
        record.source,
        record.eventDate,
        record.startTime ?? "all day",
        record.site,
      ]
        .map(csvCell)
        .join(",")
    );
    return [header.join(","), ...rows].join("\n");
  }

  const api = {
    createRecord,
    summarize,
    buildSampleRecords,
    findDuplicate,
    toCsv,
    timeOfDayBucket,
    TIME_OF_DAY_BUCKETS,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).analytics = api;
})(globalThis);
