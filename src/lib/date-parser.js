/**
 * Date and time extraction from free-form event text.
 *
 * Pure functions with no DOM or Chrome dependencies, so they run in the
 * content script and in Node unit tests alike. Every function that depends on
 * "today" takes `now` as a parameter instead of reading the clock itself.
 */
(function (global) {
  "use strict";

  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  // Full names are listed before abbreviations so the longest match wins, and
  // every name must end on a word boundary ("decide" is not "dec").
  const MONTH_PATTERN =
    "(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|" +
    "august|aug|september|sept|sep|october|oct|november|nov|december|dec)\\.?(?![a-z])";

  const WEEKDAY_PATTERN =
    "(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|" +
    "friday|fri|saturday|sat)\\.?(?![a-z])";

  const MERIDIEM_PATTERN = "(a\\.?m\\.?|p\\.?m\\.?)(?![a-z])";
  const RANGE_SEPARATOR = "(?:-|–|—|to|until|till|thru|through)";

  const MONTH_ABBREVIATIONS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const WEEKDAY_ABBREVIATIONS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  /** @param {number} value */
  const padTwo = (value) => String(value).padStart(2, "0");

  /**
   * Formats a Date as YYYY-MM-DD in local time.
   * @param {Date} date
   * @returns {string}
   */
  function formatIsoDate(date) {
    return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;
  }

  /** @param {Date} now */
  function startOfDay(now) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  /** @param {string} name */
  const monthIndexFromName = (name) => MONTH_ABBREVIATIONS.indexOf(name.slice(0, 3).toLowerCase());

  /**
   * Builds a date, filling in the year when the text left it out.
   * A yearless date that has already passed is assumed to mean next year
   * (a flyer for "Jan 5" seen in December is about the coming January).
   *
   * @param {number} monthIndex 0-11
   * @param {number} day
   * @param {string|undefined} yearText
   * @param {Date} now
   * @returns {Date|null} null when the day doesn't exist in that month
   */
  function buildDate(monthIndex, day, yearText, now) {
    let year = yearText ? Number(yearText) : now.getFullYear();
    if (yearText && year < 100) year += 2000;

    let date = new Date(year, monthIndex, day);
    if (date.getMonth() !== monthIndex) return null; // e.g. Feb 31

    if (!yearText) {
      const yesterday = new Date(startOfDay(now).getTime() - MS_PER_DAY);
      if (date < yesterday) date = new Date(year + 1, monthIndex, day);
    }
    return date;
  }

  /**
   * Finds the first recognizable date in the text.
   *
   * Supports, in priority order: ISO (2026-10-16), "Oct 16[, 2026]",
   * "16 Oct[ 2026]", US numeric (10/16[/26]), today/tonight/tomorrow,
   * and weekday names ("Friday", "next Tue").
   *
   * @param {string} text
   * @param {Date} [now]
   * @returns {Date|null}
   */
  function findDate(text, now = new Date()) {
    let match;

    if ((match = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) {
      return buildDate(Number(match[2]) - 1, Number(match[3]), match[1], now);
    }

    const monthFirst = new RegExp(`\\b${MONTH_PATTERN}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?`, "i");
    if ((match = text.match(monthFirst))) {
      return buildDate(monthIndexFromName(match[1]), Number(match[2]), match[3], now);
    }

    const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_PATTERN}(?:,?\\s*(\\d{4}))?`, "i");
    if ((match = text.match(dayFirst))) {
      return buildDate(monthIndexFromName(match[2]), Number(match[1]), match[3], now);
    }

    if ((match = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/))) {
      return buildDate(Number(match[1]) - 1, Number(match[2]), match[3], now);
    }

    const today = startOfDay(now);
    if (/\btomorrow\b/i.test(text)) return new Date(today.getTime() + MS_PER_DAY);
    if (/\b(today|tonight)\b/i.test(text)) return today;

    const weekday = new RegExp(`\\b(next\\s+)?${WEEKDAY_PATTERN}`, "i");
    if ((match = text.match(weekday))) {
      const targetDay = WEEKDAY_ABBREVIATIONS.indexOf(match[2].slice(0, 3).toLowerCase());
      let daysAhead = (targetDay - today.getDay() + 7) % 7;
      if (match[1] && daysAhead === 0) daysAhead = 7;
      return new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysAhead);
    }

    return null;
  }

  /**
   * Converts a 12- or 24-hour clock reading to minutes since midnight.
   * @param {string} hourText
   * @param {string|undefined} minuteText
   * @param {string|undefined} meridiem "am", "p.m.", etc.
   * @returns {number|null} null for impossible times like 13pm or 9:75
   */
  function toMinutes(hourText, minuteText, meridiem) {
    let hours = Number(hourText);
    const minutes = Number(minuteText || 0);
    if (minutes > 59) return null;

    if (meridiem) {
      if (hours < 1 || hours > 12) return null;
      const isPm = meridiem.toLowerCase().startsWith("p");
      if (isPm && hours < 12) hours += 12;
      if (!isPm && hours === 12) hours = 0;
    } else if (hours > 23) {
      return null;
    }
    return hours * 60 + minutes;
  }

  /**
   * Formats minutes since midnight as HH:MM (wrapping past midnight).
   * @param {number} totalMinutes
   * @returns {string}
   */
  function formatTime(totalMinutes) {
    const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
    return `${padTwo(Math.floor(wrapped / 60))}:${padTwo(wrapped % 60)}`;
  }

  /**
   * Adds minutes to an HH:MM string.
   * @param {string} time HH:MM
   * @param {number} minutesToAdd
   * @returns {string}
   */
  function addMinutes(time, minutesToAdd) {
    const [hours, minutes] = time.split(":").map(Number);
    return formatTime(hours * 60 + minutes + minutesToAdd);
  }

  /**
   * Finds a start (and, if written, end) time.
   *
   * Handles "7-9pm", "7:30 PM – 9 PM", "11 to 1pm", "18:00-20:00",
   * single times with a colon or am/pm, and "noon". Bare numbers like
   * "16" are ignored so day-of-month digits aren't mistaken for times.
   *
   * @param {string} text
   * @returns {{ start: string|null, end: string|null }}
   */
  function findTimeRange(text) {
    let match;

    const twelveHourRange = new RegExp(
      `\\b(\\d{1,2})(?::(\\d{2}))?\\s*(?:${MERIDIEM_PATTERN})?\\s*${RANGE_SEPARATOR}\\s*` +
        `(\\d{1,2})(?::(\\d{2}))?\\s*${MERIDIEM_PATTERN}`,
      "i"
    );
    if ((match = text.match(twelveHourRange))) {
      const [, startHour, startMinute, startMeridiem, endHour, endMinute, endMeridiem] = match;
      const end = toMinutes(endHour, endMinute, endMeridiem);
      let start = toMinutes(startHour, startMinute, startMeridiem || endMeridiem);
      // "11-1pm" means 11am to 1pm: if borrowing the end's am/pm puts the
      // start after the end, the start must be in the other half of the day.
      if (!startMeridiem && start !== null && end !== null && start > end) {
        start = toMinutes(startHour, startMinute, endMeridiem.toLowerCase().startsWith("p") ? "am" : "pm");
      }
      if (start !== null && end !== null) return { start: formatTime(start), end: formatTime(end) };
    }

    if ((match = text.match(/\b(\d{1,2}):(\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}):(\d{2})\b/))) {
      const start = toMinutes(match[1], match[2]);
      const end = toMinutes(match[3], match[4]);
      if (start !== null && end !== null) return { start: formatTime(start), end: formatTime(end) };
    }

    const twelveHourSingle = new RegExp(`\\b(\\d{1,2})(?::(\\d{2}))?\\s*${MERIDIEM_PATTERN}`, "i");
    if ((match = text.match(twelveHourSingle)) || (match = text.match(/\b(\d{1,2}):(\d{2})\b/))) {
      const start = toMinutes(match[1], match[2], match[3]);
      if (start !== null) return { start: formatTime(start), end: null };
    }

    if (/\bnoon\b/i.test(text)) return { start: "12:00", end: null };
    if (/\bmidnight\b/i.test(text)) return { start: "00:00", end: null };

    return { start: null, end: null };
  }

  const api = {
    MONTH_PATTERN,
    WEEKDAY_PATTERN,
    formatIsoDate,
    findDate,
    findTimeRange,
    addMinutes,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).dateParser = api;
})(globalThis);
