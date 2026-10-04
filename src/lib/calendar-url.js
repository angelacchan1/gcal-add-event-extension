/**
 * Builds Google Calendar "create event" links.
 *
 * Uses the public TEMPLATE URL, which opens a pre-filled event in the user's
 * own signed-in calendar. No OAuth, API keys, or stored credentials needed.
 */
(function (global) {
  "use strict";

  const CALENDAR_BASE_URL = "https://calendar.google.com/calendar/render";
  // Browsers and Google both cap URL length; keep the details field well under it.
  const MAX_DETAILS_LENGTH = 1500;
  const MAX_FIELD_LENGTH = 500;

  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const CLOCK_TIME = /^\d{2}:\d{2}$/;

  /**
   * @param {string} isoDate YYYY-MM-DD
   * @param {number} days
   * @returns {string} YYYYMMDD
   */
  function shiftCompactDate(isoDate, days) {
    const [year, month, day] = isoDate.split("-").map(Number);
    const shifted = new Date(year, month - 1, day + days);
    return [shifted.getFullYear(), shifted.getMonth() + 1, shifted.getDate()]
      .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0"))
      .join("");
  }

  /** @param {string} time HH:MM → HHMM00 */
  const compactTime = (time) => `${time.replace(":", "")}00`;

  /**
   * Formats the `dates` parameter Google expects.
   * All-day:  20261016/20261017       (end date is exclusive)
   * Timed:    20261016T190000/20261016T210000  (local time + ctz param)
   *
   * @param {{ date: string, startTime: string, endTime: string, allDay: boolean }} event
   * @returns {string}
   */
  function formatDatesParam({ date, startTime, endTime, allDay }) {
    if (allDay) return `${shiftCompactDate(date, 0)}/${shiftCompactDate(date, 1)}`;
    // An end earlier than the start means the event runs past midnight.
    const endDayOffset = endTime <= startTime ? 1 : 0;
    return `${shiftCompactDate(date, 0)}T${compactTime(startTime)}/${shiftCompactDate(date, endDayOffset)}T${compactTime(endTime)}`;
  }

  /**
   * Validates an event before building the link.
   * @param {import("./event-parser.js").EventDraft} event
   * @returns {string[]} human-readable problems; empty when valid
   */
  function validateEvent(event) {
    const problems = [];
    if (!event.title?.trim()) problems.push("Add a title.");
    if (!ISO_DATE.test(event.date ?? "")) problems.push("Pick a date.");
    if (!event.allDay) {
      if (!CLOCK_TIME.test(event.startTime ?? "")) problems.push("Pick a start time, or choose All day.");
      if (!CLOCK_TIME.test(event.endTime ?? "")) problems.push("Pick an end time, or choose All day.");
    }
    return problems;
  }

  /**
   * @param {string} value
   * @param {number} limit
   */
  const clip = (value, limit) => (value ?? "").trim().slice(0, limit);

  /**
   * Builds the Google Calendar link for a validated event.
   * @param {import("./event-parser.js").EventDraft} event
   * @param {string} [timeZone] IANA zone; defaults to the browser's
   * @returns {string}
   * @throws {Error} if the event fails validation
   */
  function buildCalendarUrl(event, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
    const problems = validateEvent(event);
    if (problems.length > 0) throw new Error(problems.join(" "));

    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: clip(event.title, MAX_FIELD_LENGTH),
      dates: formatDatesParam(event),
    });
    if (!event.allDay && timeZone) params.set("ctz", timeZone);
    if (event.location?.trim()) params.set("location", clip(event.location, MAX_FIELD_LENGTH));
    if (event.details?.trim()) params.set("details", clip(event.details, MAX_DETAILS_LENGTH));

    return `${CALENDAR_BASE_URL}?${params.toString()}`;
  }

  /**
   * Only links to Google Calendar's create page are ever opened.
   * @param {string} url
   * @returns {boolean}
   */
  function isCalendarUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://calendar.google.com" && parsed.pathname === "/calendar/render";
    } catch {
      return false;
    }
  }

  const api = { buildCalendarUrl, validateEvent, isCalendarUrl, CALENDAR_BASE_URL };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarUrl = api;
})(globalThis);
