/**
 * A year of activity as a grid, like GitHub's contribution graph: one column
 * per week (Sunday at the top), one square per day, shaded by how many events
 * were added that day. Pure logic; charts.js draws it.
 */
(function (global) {
  "use strict";

  const WEEKS = 53;
  const LEVELS = 4;

  /** @param {Date} date */
  const isoDay = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  /**
   * 0 for none, then 1–4 by quarters of the busiest day (so one busy day doesn't wash out the rest).
   * @param {number} count
   * @param {number} max
   */
  function levelFor(count, max) {
    if (count <= 0 || max <= 0) return 0;
    return Math.min(LEVELS, Math.max(1, Math.ceil((count / max) * LEVELS)));
  }

  /**
   * @param {Array<{ addedOn: string, sample?: boolean }>} records
   * @param {{ now?: Date, weeks?: number }} [options]
   * @returns {{
   *   weeks: Array<Array<{ day: string, count: number, level: number, future: boolean }>>,
   *   months: Array<{ label: string, week: number }>,
   *   total: number, max: number, activeDays: number,
   * }}
   */
  function yearGrid(records, { now = new Date(), weeks = WEEKS } = {}) {
    const counts = new Map();
    for (const record of records) {
      if (record.sample || typeof record.addedOn !== "string") continue;
      counts.set(record.addedOn, (counts.get(record.addedOn) ?? 0) + 1);
    }
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayIso = isoDay(today);
    // The grid ends with this week's Saturday; it starts `weeks` Sundays back.
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() - (weeks - 1) * 7);

    const days = Array.from({ length: weeks * 7 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      const day = isoDay(date);
      return { day, count: day <= todayIso ? (counts.get(day) ?? 0) : 0, future: day > todayIso, date };
    });
    const max = Math.max(0, ...days.map((entry) => entry.count));
    const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short" });
    const months = [];
    const grid = [];
    for (let week = 0; week < weeks; week += 1) {
      const column = days.slice(week * 7, week * 7 + 7);
      // Label a column when a new month starts in it (and leave room after the previous label).
      const firstOfMonth = column.find((entry) => entry.date.getDate() === 1);
      if (firstOfMonth && (months.length === 0 || week - months[months.length - 1].week >= 3)) {
        months.push({ label: monthLabel.format(firstOfMonth.date), week });
      }
      grid.push(column.map(({ day, count, future }) => ({ day, count, future, level: levelFor(count, max) })));
    }
    const inGrid = days.filter((entry) => !entry.future);
    return {
      weeks: grid,
      months,
      total: inGrid.reduce((sum, entry) => sum + entry.count, 0),
      max,
      activeDays: inGrid.filter((entry) => entry.count > 0).length,
    };
  }

  const api = { yearGrid, levelFor, LEVELS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).heatmap = api;
})(globalThis);
