/**
 * Builds Google Calendar "create event" links.
 *
 * Uses the public TEMPLATE URL, which opens a pre-filled event in the user's
 * own signed-in calendar. No OAuth, API keys, or stored credentials needed.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./recurrence.js")} */
  const recurrence = load("recurrence", "./recurrence.js");
  /** @type {typeof import("./time-zones.js")} */
  const timeZones = load("timeZones", "./time-zones.js");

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
   * All-day:  20261016/20261019       (end date is exclusive)
   * Timed:    20261016T190000/20261016T210000  (wall-clock time + ctz param)
   *
   * @param {{ date: string, endDate?: string, startTime: string, endTime: string, allDay: boolean }} event
   * @returns {string}
   */
  function formatDatesParam({ date, endDate, startTime, endTime, allDay }) {
    if (allDay) return `${shiftCompactDate(date, 0)}/${shiftCompactDate(endDate || date, 1)}`;
    // Without an end date, an end earlier than the start means the event runs past midnight.
    const endDayOffset = endDate ? 0 : endTime <= startTime ? 1 : 0;
    const endDay = shiftCompactDate(endDate || date, endDayOffset);
    return `${shiftCompactDate(date, 0)}T${compactTime(startTime)}/${endDay}T${compactTime(endTime)}`;
  }

  /**
   * @param {import("./event-parser.js").EventDraft} event
   * @returns {string|null} a problem with the end, or null
   */
  function endProblem(event) {
    if (!event.endDate) return null;
    if (!ISO_DATE.test(event.endDate)) return "Pick an end date.";
    const endsBeforeStart = event.allDay
      ? event.endDate < event.date
      : `${event.endDate}T${event.endTime}` <= `${event.date}T${event.startTime}`;
    return endsBeforeStart ? "The event ends before it starts." : null;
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
    if (problems.length === 0) {
      const end = endProblem(event);
      if (end) problems.push(end);
    }
    if (event.timeZone && !timeZones.isValidTimeZone(event.timeZone)) problems.push("Pick a valid time zone.");
    problems.push(...recurrence.validateRecurrence(event.repeat, event.date));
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
   * @param {string} [defaultTimeZone] IANA zone used when the event doesn't name one; defaults to the browser's
   * @returns {string}
   * @throws {Error} if the event fails validation
   */
  function buildCalendarUrl(event, defaultTimeZone = timeZones.browserTimeZone()) {
    const problems = validateEvent(event);
    if (problems.length > 0) throw new Error(problems.join(" "));

    const timeZone = event.timeZone || defaultTimeZone;
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: clip(event.title, MAX_FIELD_LENGTH),
      dates: formatDatesParam(event),
    });
    if (!event.allDay && timeZone) params.set("ctz", timeZone);
    if (event.repeat) {
      params.set("recur", recurrence.toRRule(event.repeat, { date: event.date, allDay: event.allDay, timeZone }));
    }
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
