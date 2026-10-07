/**
 * Reminders: how long before an event Google Calendar should notify you.
 * Each category has its own preset (exams get a day's and an hour's notice by
 * default). Presets apply when events are added with one click and in .ics
 * files; a filled-in Calendar tab uses the calendar's own default reminders.
 * Pure logic, shared by the background, the card, and the settings page.
 */
(function (global) {
  "use strict";

  // Google Calendar allows up to 5 reminders, each at most 4 weeks before.
  const MAX_REMINDERS = 5;
  const MAX_MINUTES = 40320;

  /** The choices offered in settings, in minutes before the event. */
  const CHOICES = Object.freeze([0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080]);

  /**
   * Defaults per category. null means "use the calendar's own default reminders".
   * @type {Readonly<Record<string, number[] | null>>}
   */
  const DEFAULTS = Object.freeze({
    fitness: [30],
    "before-lunch": [15],
    academic: [1440, 60],
    social: [60],
    work: [10],
    other: null,
  });

  /**
   * A clean list: whole minutes in range, no repeats, largest first, at most 5.
   * Anything else (not a list) means "the calendar's default".
   * @param {unknown} value
   * @returns {number[] | null}
   */
  function sanitizeList(value) {
    if (!Array.isArray(value)) return null;
    const minutes = value.filter((item) => Number.isInteger(item) && item >= 0 && item <= MAX_MINUTES);
    return [...new Set(minutes)].sort((a, b) => b - a).slice(0, MAX_REMINDERS);
  }

  /**
   * Every category's presets, falling back to the defaults for anything missing or invalid.
   * @param {unknown} raw
   * @returns {Record<string, number[] | null>}
   */
  function sanitizePresets(raw) {
    const source = raw && typeof raw === "object" ? /** @type {Record<string, unknown>} */ (raw) : {};
    return Object.fromEntries(
      Object.entries(DEFAULTS).map(([category, fallback]) => {
        if (!(category in source)) return [category, fallback ? [...fallback] : null];
        return [category, source[category] === null ? null : (sanitizeList(source[category]) ?? fallback)];
      })
    );
  }

  /**
   * @param {string} category
   * @param {Record<string, number[] | null>} presets
   * @returns {number[] | null}
   */
  function remindersFor(category, presets) {
    const value = presets?.[category] ?? presets?.other ?? null;
    return value ? [...value] : null;
  }

  /**
   * 90 → "1 hour 30 minutes", 1440 → "1 day", 0 → "At the start".
   * @param {number} minutes
   */
  function formatMinutes(minutes) {
    if (minutes === 0) return "At the start";
    const parts = [];
    const units = [
      [10080, "week"],
      [1440, "day"],
      [60, "hour"],
      [1, "minute"],
    ];
    let rest = minutes;
    for (const [size, name] of units) {
      const count = Math.floor(rest / /** @type {number} */ (size));
      if (count > 0) parts.push(`${count} ${name}${count === 1 ? "" : "s"}`);
      rest %= /** @type {number} */ (size);
    }
    return parts.join(" ");
  }

  /**
   * [1440, 60] → "1 day and 1 hour before"; null → "Calendar default".
   * @param {number[] | null} list
   */
  function describe(list) {
    if (list === null) return "Calendar default";
    if (list.length === 0) return "No reminders";
    const labels = list.map((minutes) => (minutes === 0 ? "at the start" : formatMinutes(minutes)));
    const joined = labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}` : labels[0];
    const sentence = list.every((minutes) => minutes === 0) ? joined : `${joined} before`;
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
  }

  /**
   * The Google Calendar API's `reminders` field.
   * @param {number[] | null} list
   */
  function toResource(list) {
    if (list === null) return { useDefault: true };
    return { useDefault: false, overrides: list.map((minutes) => ({ method: "popup", minutes })) };
  }

  const api = {
    CHOICES,
    DEFAULTS,
    MAX_REMINDERS,
    sanitizeList,
    sanitizePresets,
    remindersFor,
    formatMinutes,
    describe,
    toResource,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).reminders = api;
})(globalThis);
