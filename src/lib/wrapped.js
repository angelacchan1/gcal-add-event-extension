/**
 * "Semester Wrapped": a recap of the events you added this term, for the
 * swipeable cards on your dashboard. Built only from the dashboard's records
 * (dates, category, capture method), never titles. Pure logic.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./analytics.js")} */
  const analytics = load("analytics", "./analytics.js");
  /** @type {typeof import("./categories.js")} */
  const categories = load("categories", "./categories.js");

  /** @param {Date} date */
  const isoDay = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  /** @param {string} day */
  const parseDay = (day) => {
    const [year, month, date] = day.split("-").map(Number);
    return new Date(year, month - 1, date);
  };

  /**
   * The school term `now` falls in: Spring (Jan–May), Summer (Jun to mid-Aug), Fall (mid-Aug–Dec).
   * @param {Date} now
   * @returns {{ name: string, start: string, end: string }}
   */
  function termFor(now) {
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = now.getDate();
    if (month <= 4) return { name: `Spring ${year}`, start: `${year}-01-01`, end: `${year}-05-31` };
    if (month < 7 || (month === 7 && day < 15)) {
      return { name: `Summer ${year}`, start: `${year}-06-01`, end: `${year}-08-14` };
    }
    return { name: `Fall ${year}`, start: `${year}-08-15`, end: `${year}-12-31` };
  }

  /** Monday of the week a day falls in. */
  function weekStart(day) {
    const date = parseDay(day);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return isoDay(date);
  }

  /**
   * The largest group, with its share of the total; ties go to the first in `order`.
   * @param {string[]} keys
   * @param {string[]} order
   */
  function topOf(keys, order) {
    if (keys.length === 0) return null;
    const counts = new Map();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    const [key, count] = [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0])
    )[0];
    return { key, count, share: Math.round((count / keys.length) * 100) };
  }

  /**
   * @param {EventRecord[]} records
   * @param {{ now?: Date }} [options]
   */
  function computeWrapped(records, { now = new Date() } = {}) {
    const term = termFor(now);
    const today = isoDay(now);
    const inTerm = records.filter(
      (record) =>
        !record.sample && record.addedOn >= term.start && record.addedOn <= term.end && record.addedOn <= today
    );

    const weekCounts = new Map();
    for (const record of inTerm) {
      const week = weekStart(record.eventDate);
      weekCounts.set(week, (weekCounts.get(week) ?? 0) + 1);
    }
    const busiest = [...weekCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

    const category = topOf(
      inTerm.map((record) => record.category),
      categories.CATEGORIES.map((entry) => entry.id)
    );
    const method = topOf(
      inTerm.map((record) => record.inputType),
      ["text", "screenshot", "image", "syllabus", "calendar-file"]
    );
    const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const weekday = topOf(
      inTerm.map((record) => weekdayNames[parseDay(record.eventDate).getDay()]),
      weekdayNames
    );
    const streak = analytics.streaks(inTerm, { now });

    const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short" });
    const months = [];
    for (
      let date = parseDay(term.start);
      isoDay(date) <= term.end;
      date = new Date(date.getFullYear(), date.getMonth() + 1, 1)
    ) {
      const prefix = isoDay(date).slice(0, 7);
      months.push({
        label: monthLabel.format(date),
        count: inTerm.filter((record) => record.addedOn.startsWith(prefix)).length,
      });
    }

    return {
      term: term.name,
      total: inTerm.length,
      activeDays: streak.activeDays,
      bestStreak: streak.best,
      busiestWeek: busiest ? { start: busiest[0], count: busiest[1] } : null,
      topCategory: category
        ? {
            id: category.key,
            label: categories.categoryLabel(category.key),
            count: category.count,
            share: category.share,
          }
        : null,
      favoriteMethod: method
        ? {
            inputType: method.key,
            label: analytics.INPUT_TYPE_LABELS[method.key],
            count: method.count,
            share: method.share,
          }
        : null,
      busiestWeekday: weekday ? { label: weekday.key, count: weekday.count } : null,
      months,
    };
  }

  const api = { termFor, computeWrapped, weekStart };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).wrapped = api;
})(globalThis);
