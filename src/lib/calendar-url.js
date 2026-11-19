/**
 * Builds Google Calendar "create event" links.
 *
 * Uses the public TEMPLATE URL, which opens a pre-filled event in the user's
 * own signed-in calendar. No OAuth, API keys, or stored credentials needed.
 *
 * Never a dead end: an event with missing or inconsistent details still gets
 * a working link. `checkEvent` lists what isn't right (and what will happen
 * instead) so the card can warn before adding; `prepareEvent` applies those
 * same fallbacks when the link is built.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./recurrence.js")} */
  const recurrence = load("recurrence", "./recurrence.js");
  /** @type {typeof import("./time-zones.js")} */
  const timeZones = load("timeZones", "./time-zones.js");
  /** @type {typeof import("./date-parser.js")} */
  const dateParser = load("dateParser", "./date-parser.js");

  const CALENDAR_BASE_URL = "https://calendar.google.com/calendar/render";
  // Browsers and Google both cap URL length; keep the details field well under it.
  const MAX_DETAILS_LENGTH = 1500;
  const MAX_FIELD_LENGTH = 500;
  const DEFAULT_DURATION_MINUTES = 60;

  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

  /** @param {unknown} value */
  const isRealDate = (value) =>
    typeof value === "string" &&
    ISO_DATE.test(value) &&
    dateParser.formatIsoDate(dateParser.parseIsoDate(value)) === value;
  /** @param {unknown} value */
  const isClockTime = (value) => typeof value === "string" && CLOCK_TIME.test(value);

  /**
   * @param {string} isoDate YYYY-MM-DD
   * @param {number} days
   * @returns {string} YYYYMMDD
   */
  function shiftCompactDate(isoDate, days) {
    return dateParser.addDays(isoDate, days).replace(/-/g, "");
  }

  /** @param {string} time HH:MM → HHMM00 */
  const compactTime = (time) => `${time.replace(":", "")}00`;

  /**
   * A problem with an event, in words, with what will happen if it's added anyway.
   * @typedef {{ field: string, message: string }} EventWarning
   */

  /**
   * The same event with every fallback applied, ready for a link.
   * @param {Partial<EventDraft>} event
   * @param {{ now?: Date }} [options]
   * @returns {{ event: EventDraft, warnings: EventWarning[] }}
   */
  function review(event, { now = new Date() } = {}) {
    /** @type {EventWarning[]} */
    const warnings = [];
    const warn = (field, message) => warnings.push({ field, message });

    const title = String(event?.title ?? "").trim();
    if (!title) warn("title", "No title, so Google Calendar will show “(No title)”.");

    const date = isRealDate(event?.date) ? event.date : "";
    if (!date)
      warn("date", "No date. Google Calendar will open on a default day, so pick the right one before saving.");

    let allDay = Boolean(event?.allDay);
    let startTime = isClockTime(event?.startTime) ? event.startTime : "";
    let endTime = isClockTime(event?.endTime) ? event.endTime : "";
    let endDate = isRealDate(event?.endDate) ? event.endDate : date;
    // Without an end date, an end time before the start means the event runs past midnight.
    if (date && !isRealDate(event?.endDate) && startTime && endTime && endTime <= startTime) {
      endDate = dateParser.addDays(date, 1);
    }

    if (date && !allDay && !startTime) {
      warn("startTime", "No start time, so it will be added as an all-day event.");
      allDay = true;
    } else if (date && !allDay && !endTime) {
      if (event?.aiExtracted) warn("endTime", "No end time was provided. Choose an end time before saving.");
      else {
        warn("endTime", "No end time, so it will be 1 hour long.");
        ({ date: endDate, time: endTime } = dateParser.shiftDateTime(date, startTime, DEFAULT_DURATION_MINUTES));
      }
    }
    if (allDay) {
      startTime = "";
      endTime = "";
    }

    if (date) {
      const endsBeforeStart = allDay
        ? endDate < date
        : Boolean(endTime) && `${endDate}T${endTime}` <= `${date}T${startTime}`;
      if (endsBeforeStart) {
        if (allDay) {
          warn("endDate", "The end date is before the start, so it will be a one-day event.");
          endDate = date;
        } else {
          warn("endDate", "The end is before the start, so it will be 1 hour long.");
          ({ date: endDate, time: endTime } = dateParser.shiftDateTime(date, startTime, DEFAULT_DURATION_MINUTES));
        }
      }
    }

    let timeZone = typeof event?.timeZone === "string" ? event.timeZone : "";
    if (timeZone && !timeZones.isValidTimeZone(timeZone)) {
      warn("timeZone", "Unknown time zone, so your own time zone will be used.");
      timeZone = "";
    }

    let repeat = event?.repeat ?? null;
    if (repeat) {
      const problems = recurrence.validateRecurrence(repeat, date);
      if (problems.includes("Pick how the event repeats.") || !date) {
        warn("repeat", "The repeat setting can't be used, so the event won't repeat.");
        repeat = null;
      } else if (problems.length > 0) {
        warn("repeat", "The repeat end date is before the event starts, so it will repeat with no end date.");
        repeat = { ...repeat, until: "" };
      }
    }

    if (date) {
      const today = dateParser.formatIsoDate(now);
      const repeatsLater = Boolean(repeat) && (!repeat.until || repeat.until >= today);
      if (endDate < today && !repeatsLater) warn("date", "This date has already passed.");
    }

    return {
      event: {
        title,
        ...(event?.aiExtracted ? { aiExtracted: true } : {}),
        date,
        startTime,
        endDate: date ? endDate : "",
        endTime,
        allDay: allDay || !date,
        timeZone,
        location: String(event?.location ?? "").trim(),
        details: String(event?.details ?? "").trim(),
        repeat,
      },
      warnings,
    };
  }

  /**
   * What isn't right about an event for Google Calendar. The event can still
   * be added; each warning says what will happen instead.
   * @param {Partial<EventDraft>} event
   * @param {{ now?: Date }} [options]
   * @returns {EventWarning[]}
   */
  function checkEvent(event, options) {
    return review(event, options).warnings;
  }

  /**
   * The event with all fallbacks applied.
   * @param {Partial<EventDraft>} event
   * @returns {EventDraft}
   */
  function prepareEvent(event) {
    const ready = review(event).event;
    if (event?.aiExtracted && !ready.allDay && !ready.endTime)
      throw new Error("No end time was provided. Choose an end time before saving.");
    return ready;
  }

  /**
   * Formats the `dates` parameter Google expects.
   * All-day:  20261016/20261019       (end date is exclusive)
   * Timed:    20261016T190000/20261016T210000  (wall-clock time + ctz param)
   * @param {EventDraft} event a prepared event with a date
   */
  function formatDatesParam({ date, endDate, startTime, endTime, allDay }) {
    if (allDay) return `${shiftCompactDate(date, 0)}/${shiftCompactDate(endDate || date, 1)}`;
    return `${shiftCompactDate(date, 0)}T${compactTime(startTime)}/${shiftCompactDate(endDate, 0)}T${compactTime(endTime)}`;
  }

  /**
   * @param {string} value
   * @param {number} limit
   */
  const clip = (value, limit) => (value ?? "").trim().slice(0, limit);

  /**
   * Builds the Google Calendar link. Always returns a link: anything missing
   * is left for the user to fill in on Google's page (see checkEvent).
   * @param {Partial<EventDraft>} event
   * @param {string} [defaultTimeZone] IANA zone used when the event doesn't name one; defaults to the browser's
   * @returns {string}
   */
  function buildCalendarUrl(event, defaultTimeZone = timeZones.browserTimeZone()) {
    const ready = prepareEvent(event);
    const timeZone = ready.timeZone || defaultTimeZone;
    const params = new URLSearchParams({ action: "TEMPLATE" });
    if (ready.title) params.set("text", clip(ready.title, MAX_FIELD_LENGTH));
    if (ready.date) params.set("dates", formatDatesParam(ready));
    if (ready.date && !ready.allDay && timeZone) params.set("ctz", timeZone);
    if (ready.location) params.set("location", clip(ready.location, MAX_FIELD_LENGTH));
    if (ready.details) params.set("details", clip(ready.details, MAX_DETAILS_LENGTH));
    if (ready.repeat && ready.date) {
      params.set("recur", recurrence.toRRule(ready.repeat, { date: ready.date, allDay: ready.allDay, timeZone }));
    }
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

  /** Account routing is a hint; the user must still verify Google's active profile. */
  function withAccount(url, email) {
    if (!isCalendarUrl(url)) throw new Error("Blocked an unexpected link.");
    const target = new URL(url);
    target.searchParams.delete("authuser");
    if (typeof email === "string" && email.trim()) target.searchParams.set("authuser", email.trim());
    return target.href;
  }

  /** Minimum information for a direct Calendar draft; optional fields use prepareEvent's fallbacks. */
  function canOpenDirectly(event) {
    return typeof event?.title === "string" && Boolean(event.title.trim()) && isRealDate(event.date);
  }

  /** Missing extracted end times use an explicit product default, never a claimed source fact. */
  function withDefaultEnd(event) {
    if (
      !event.aiExtracted ||
      event.allDay ||
      !isRealDate(event.date) ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.startTime || "") ||
      event.endTime
    )
      return event;
    const end = dateParser.shiftDateTime(event.date, event.startTime, 60);
    return {
      ...event,
      endDate: end.date,
      endTime: end.time,
      durationAssumed: true,
      checks: [
        ...(event.checks || []),
        {
          field: "endTime",
          message: "End time not provided. Using a one-hour default; change it if needed.",
        },
      ],
    };
  }

  function directDefaults(event, raw = {}) {
    const duration = [15, 30, 45, 60, 90, 120].includes(raw.duration) ? raw.duration : 60;
    const result = { ...withDefaultEnd(event) };
    if (
      result.startTime &&
      !result.endTime &&
      !result.aiExtracted &&
      !result.fromPage &&
      !dateParser.findTimeRange(result.details || "").end &&
      !dateParser.findDateTimeSpan(result.details || "", new Date()) &&
      isRealDate(result.date)
    ) {
      const end = dateParser.shiftDateTime(result.date, result.startTime, duration);
      result.endTime = end.time;
      result.endDate = end.date;
    }
    return result;
  }
  const api = {
    buildCalendarUrl,
    withAccount,
    checkEvent,
    prepareEvent,
    isCalendarUrl,
    canOpenDirectly,
    directDefaults,
    withDefaultEnd,
    CALENDAR_BASE_URL,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarUrl = api;
})(globalThis);
