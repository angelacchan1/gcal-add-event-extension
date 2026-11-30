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
   * Whether this browser's language writes numeric dates day first ("5/10" is 5 October, as in most of the world)
   * or month first (May 10, as in the US).
   * @param {string} [locale]
   */
  function prefersDayFirst(locale) {
    try {
      const parts = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" }).formatToParts(
        new Date(2026, 0, 2)
      );
      const day = parts.findIndex((part) => part.type === "day");
      const month = parts.findIndex((part) => part.type === "month");
      return day >= 0 && month >= 0 && day < month;
    } catch {
      return false;
    }
  }

  // Pages read the browser's language; Node (the tests) starts month-first so results don't depend on the computer.
  let dayFirstNumbers = typeof document === "undefined" ? false : prefersDayFirst(globalThis.navigator?.language);

  /**
   * Sets how an ambiguous numeric date ("5/10") is read: true for day first.
   * @param {boolean} value
   */
  function setDayFirst(value) {
    dayFirstNumbers = Boolean(value);
  }
  function withDateOrder(order, read) {
    const previous = dayFirstNumbers;
    if (order !== "auto") dayFirstNumbers = order === "day-first";
    try {
      return read();
    } finally {
      dayFirstNumbers = previous;
    }
  }

  /**
   * Which of two numbers is the month: the only possible reading when one is over 12 ("14/10", "10/14"),
   * otherwise the given preference.
   * @param {string} first
   * @param {string} second
   * @param {boolean} dayFirst
   * @returns {{ month: number, day: number } | null}
   */
  function numericOrder(first, second, dayFirst) {
    const a = Number(first);
    const b = Number(second);
    if (a > 12 && b > 12) return null;
    return a > 12 || (b <= 12 && dayFirst) ? { month: b, day: a } : { month: a, day: b };
  }

  /**
   * Builds a date, filling in the year when the text left it out.
   * A yearless date that has already passed is assumed to mean next year
   * (a flyer for "Jan 5" seen in December is about the coming January), unless
   * a weekday written beside it only fits this year ("Sun. 11/1" stays on the
   * Sunday that has passed, not a Monday next year).
   *
   * @param {number} monthIndex 0-11
   * @param {number} day
   * @param {string|undefined} yearText
   * @param {Date} now
   * @param {number} [weekday] 0-6, the weekday written beside the date, or -1
   * @returns {Date|null} null when the day doesn't exist in that month
   */
  function buildDate(monthIndex, day, yearText, now, weekday = -1) {
    let year = yearText ? Number(yearText) : now.getFullYear();
    if (yearText && year < 100) year += 2000;

    let date = new Date(year, monthIndex, day);
    if (date.getMonth() !== monthIndex) return null; // e.g. Feb 31

    if (!yearText) {
      const yesterday = new Date(startOfDay(now).getTime() - MS_PER_DAY);
      const fitsThisYear = weekday >= 0 && date.getDay() === weekday;
      if (date < yesterday && !fitsThisYear) date = new Date(year + 1, monthIndex, day);
    }
    return date;
  }

  /**
   * The weekday written just before a date in the text ("Sun. 11/1", "Sunday, Nov 1"), 0-6, or -1.
   * @param {string} text
   * @param {number} index where the date starts
   */
  function weekdayBefore(text, index) {
    const match = text.slice(0, index).match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s*$/i);
    return match ? WEEKDAY_ABBREVIATIONS.indexOf(match[1].toLowerCase()) : -1;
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
      return buildDate(monthIndexFromName(match[1]), Number(match[2]), match[3], now, weekdayBefore(text, match.index));
    }

    const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_PATTERN}(?:,?\\s*(\\d{4}))?`, "i");
    if ((match = text.match(dayFirst))) {
      return buildDate(monthIndexFromName(match[2]), Number(match[1]), match[3], now, weekdayBefore(text, match.index));
    }

    if ((match = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/))) {
      const order = numericOrder(match[1], match[2], dayFirstNumbers);
      const date = order && buildDate(order.month - 1, order.day, match[3], now, weekdayBefore(text, match.index));
      if (date) return date;
    }

    // 21.11.26 or 11.21.26 (dots need a year, so prices and version numbers aren't read as dates). Where dotted
    // dates are common they're written day first, so an ambiguous one is read that way.
    if ((match = text.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\b/))) {
      const order = numericOrder(match[1], match[2], true);
      const date = order && buildDate(order.month - 1, order.day, match[3], now);
      if (date) return date;
    }

    const today = startOfDay(now);
    if (TOMORROW.test(text)) return new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    if (/\b(today|tonight)\b/i.test(text)) return today;

    // "Friday the 23rd" or "on the 23rd": the next date with that day of the month.
    const dayOfMonth = new RegExp(
      `\\b(?:${WEEKDAY_PATTERN}\\s*,?\\s+)?(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)\\b`,
      "i"
    );
    if ((match = text.match(dayOfMonth))) {
      const found = nextDayOfMonth(Number(match[2]), match[1], today);
      if (found) return found;
    }

    const weekday = new RegExp(`\\b(next\\s+)?${WEEKDAY_PATTERN}`, "i");
    if ((match = text.match(weekday))) {
      return weekdayDate(match[2], Boolean(match[1]), today);
    }

    return null;
  }

  const TOMORROW = /\b(?:tomorrow|tmrw|tmr|tomorow|2morrow)\b/i;

  /**
   * The coming date for a weekday name. "next Thursday" means the Thursday of
   * the following week (Sunday–Saturday), so on a Sunday it's 11 days away,
   * not 4; on a Friday, "next Tuesday" is the coming Tuesday.
   *
   * @param {string} name "Thu", "thursday", …
   * @param {boolean} isNext whether the text said "next"
   * @param {Date} today start of today
   * @returns {Date}
   */
  function weekdayDate(name, isNext, today) {
    const targetDay = WEEKDAY_ABBREVIATIONS.indexOf(name.slice(0, 3).toLowerCase());
    let daysAhead = (targetDay - today.getDay() + 7) % 7;
    if (isNext) {
      if (daysAhead === 0) daysAhead = 7;
      const inThisWeek = today.getDay() + daysAhead <= 6;
      if (inThisWeek) daysAhead += 7;
    }
    return new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysAhead);
  }

  /**
   * The next date (today or later) with the given day of the month, matching
   * the weekday too when one was named ("Friday the 23rd").
   * @param {number} day
   * @param {string|undefined} weekdayName
   * @param {Date} today
   * @returns {Date|null}
   */
  function nextDayOfMonth(day, weekdayName, today) {
    if (day < 1 || day > 31) return null;
    const wantedWeekday = weekdayName ? WEEKDAY_ABBREVIATIONS.indexOf(weekdayName.slice(0, 3).toLowerCase()) : -1;
    for (let monthOffset = 0; monthOffset < 14; monthOffset += 1) {
      const candidate = new Date(today.getFullYear(), today.getMonth() + monthOffset, day);
      if (candidate.getDate() !== day || candidate < today) continue;
      if (wantedWeekday === -1 || candidate.getDay() === wantedWeekday) return candidate;
    }
    return null;
  }

  // "until"/"till" are left out on purpose: "every Tuesday until Dec 5" is a
  // repeat end, not a multi-day event.
  const SPAN_SEPARATOR = "(?:-|–|—|to|through|thru)";
  const ORDINAL = "(?:st|nd|rd|th)?";
  // The span's last day can't be the start of a time ("Oct 16 - 7pm", "16-18:00").
  const NOT_A_TIME = "(?!\\s*(?:a\\.?m\\b|p\\.?m\\b|:\\d))";
  const MAX_SPAN_DAYS = 366;

  /**
   * Parses a YYYY-MM-DD string as a local date.
   * @param {string} isoDate
   * @returns {Date}
   */
  function parseIsoDate(isoDate) {
    const [year, month, day] = isoDate.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  /**
   * @param {string} isoDate YYYY-MM-DD
   * @param {number} days may be negative
   * @returns {string} YYYY-MM-DD
   */
  function addDays(isoDate, days) {
    const date = parseIsoDate(isoDate);
    return formatIsoDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
  }

  /**
   * Whole days from one date to another (negative when `to` is earlier).
   * @param {string} from YYYY-MM-DD
   * @param {string} to YYYY-MM-DD
   */
  function daysBetween(from, to) {
    const [a, b] = [parseIsoDate(from), parseIsoDate(to)];
    return Math.round(
      (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
        MS_PER_DAY
    );
  }

  /**
   * Builds a span's end date in the start's year, rolling into the next year
   * for spans like "Dec 30 – Jan 2". Rejects backwards or absurdly long spans.
   *
   * @param {Date|null} start
   * @param {number} endMonthIndex
   * @param {number} endDay
   * @param {string|undefined} endYearText
   * @returns {{ start: Date, end: Date } | null}
   */
  function completeSpan(start, endMonthIndex, endDay, endYearText) {
    if (!start) return null;
    let end = buildDate(endMonthIndex, endDay, endYearText ?? String(start.getFullYear()), start);
    if (end && !endYearText && end < start)
      end = buildDate(endMonthIndex, endDay, String(start.getFullYear() + 1), start);
    if (!end || end <= start) return null;
    return daysBetween(formatIsoDate(start), formatIsoDate(end)) <= MAX_SPAN_DAYS ? { start, end } : null;
  }

  /**
   * Finds a multi-day span: "Oct 16–18", "Oct 30 – Nov 2, 2026",
   * "16–18 October", "10/16 - 10/18", "2026-10-16 to 2026-10-18".
   *
   * @param {string} text
   * @param {Date} [now]
   * @returns {{ start: Date, end: Date } | null}
   */
  function findDateSpan(text, now = new Date()) {
    let match;

    const iso = /\b(\d{4})-(\d{2})-(\d{2})\s*(?:–|—|to|through|thru|-)\s*(\d{4})-(\d{2})-(\d{2})\b/i;
    if ((match = text.match(iso))) {
      return completeSpan(
        buildDate(Number(match[2]) - 1, Number(match[3]), match[1], now),
        Number(match[5]) - 1,
        Number(match[6]),
        match[4]
      );
    }

    const acrossMonths = new RegExp(
      `\\b${MONTH_PATTERN}\\s+(\\d{1,2})${ORDINAL}(?:,?\\s*(\\d{4}))?\\s*${SPAN_SEPARATOR}\\s*${MONTH_PATTERN}\\s+(\\d{1,2})${ORDINAL}\\b${NOT_A_TIME}(?:,?\\s*(\\d{4}))?`,
      "i"
    );
    if ((match = text.match(acrossMonths))) {
      const [, startMonth, startDay, startYear, endMonth, endDay, endYear] = match;
      const start = buildDate(monthIndexFromName(startMonth), Number(startDay), startYear ?? endYear, now);
      return completeSpan(start, monthIndexFromName(endMonth), Number(endDay), endYear);
    }

    const withinMonth = new RegExp(
      `\\b${MONTH_PATTERN}\\s+(\\d{1,2})${ORDINAL}\\s*${SPAN_SEPARATOR}\\s*(\\d{1,2})${ORDINAL}\\b${NOT_A_TIME}(?:,?\\s*(\\d{4}))?`,
      "i"
    );
    if ((match = text.match(withinMonth))) {
      const [, month, startDay, endDay, year] = match;
      const monthIndex = monthIndexFromName(month);
      return completeSpan(buildDate(monthIndex, Number(startDay), year, now), monthIndex, Number(endDay), year);
    }

    const dayFirst = new RegExp(
      `\\b(\\d{1,2})${ORDINAL}\\s*${SPAN_SEPARATOR}\\s*(\\d{1,2})${ORDINAL}\\s+(?:of\\s+)?${MONTH_PATTERN}(?:,?\\s*(\\d{4}))?`,
      "i"
    );
    if ((match = text.match(dayFirst))) {
      const [, startDay, endDay, month, year] = match;
      const monthIndex = monthIndexFromName(month);
      return completeSpan(buildDate(monthIndex, Number(startDay), year, now), monthIndex, Number(endDay), year);
    }

    const numeric =
      /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\s*(?:–|—|to|through|thru|-)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/i;
    if ((match = text.match(numeric))) {
      const [, first1, second1, startYear, first2, second2, endYear] = match;
      // Both ends are written the same way: day first if either can only be read so ("16/10 - 18/10").
      const dayFirst =
        Number(first1) > 12 || Number(first2) > 12
          ? true
          : Number(second1) > 12 || Number(second2) > 12
            ? false
            : dayFirstNumbers;
      const from = numericOrder(first1, second1, dayFirst);
      const to = numericOrder(first2, second2, dayFirst);
      if (from && to) {
        const start = buildDate(from.month - 1, from.day, startYear ?? endYear, now);
        return completeSpan(start, to.month - 1, to.day, endYear);
      }
    }

    return null;
  }

  /**
   * The event's first day and, for multi-day events, its last day.
   * @param {string} text
   * @param {Date} [now]
   * @returns {{ start: Date|null, end: Date|null }}
   */
  function findDateRange(text, now = new Date()) {
    const span = findDateSpan(text, now);
    return span ?? { start: findDate(text, now), end: null };
  }

  /**
   * Converts a 12- or 24-hour clock reading to minutes since midnight.
   * @param {string} hourText
   * @param {string|undefined} minuteText
   * @param {string} [meridiem] "am", "p.m.", etc.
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

  /** @param {string} time HH:MM */
  const clockMinutes = (time) => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };

  /**
   * Minutes from one date and time to another.
   * @param {string} fromDate YYYY-MM-DD
   * @param {string} fromTime HH:MM
   * @param {string} toDate YYYY-MM-DD
   * @param {string} toTime HH:MM
   * @returns {number}
   */
  function minutesBetween(fromDate, fromTime, toDate, toTime) {
    return daysBetween(fromDate, toDate) * 1440 + clockMinutes(toTime) - clockMinutes(fromTime);
  }

  /**
   * Moves a date and time by some minutes, crossing days as needed.
   * @param {string} isoDate YYYY-MM-DD
   * @param {string} time HH:MM
   * @param {number} minutes
   * @returns {{ date: string, time: string }}
   */
  function shiftDateTime(isoDate, time, minutes) {
    const total = clockMinutes(time) + minutes;
    return { date: addDays(isoDate, Math.floor(total / 1440)), time: formatTime(total) };
  }

  // Words that say which half of the day an unlabeled time ("at 7", "6-8") is in.
  const MORNING_WORDS = /\b(?:morning|breakfast|brunch|coffee|sunrise|am)\b/i;
  const EVENING_WORDS =
    /\b(?:evening|night|tonight|dinner|supper|party|concert|show|drinks|movie|gala|formal|due|deadline)\b/i;

  /**
   * Guesses am/pm for a clock hour written without one, from the hour and the
   * words around it. Student events at 1–6 are afternoons; 7–9 are usually
   * evenings; 10–11 are usually mornings.
   * @param {number} hour 1–12
   * @param {string} text
   * @returns {"am"|"pm"}
   */
  function guessMeridiem(hour, text) {
    if (hour === 12 || hour <= 6) return "pm";
    if (MORNING_WORDS.test(text)) return "am";
    if (EVENING_WORDS.test(text)) return "pm";
    return hour <= 9 ? "pm" : "am";
  }

  /** A time like "18:00" or "07:30" is clearly on a 24-hour clock. */
  const isTwentyFourHour = (hourText) => hourText.length === 2 && (hourText.startsWith("0") || Number(hourText) > 12);

  /**
   * @param {RegExpMatchArray} match
   * @param {number} groupOffset where startHour sits in the match
   */
  function twelveHourRangeFrom(match, groupOffset = 1) {
    const [startHour, startMinute, startMeridiem, endHour, endMinute, endMeridiem] = match.slice(
      groupOffset,
      groupOffset + 6
    );
    const end = toMinutes(endHour, endMinute, endMeridiem);
    let start = toMinutes(startHour, startMinute, startMeridiem || endMeridiem);
    // "11-1pm" means 11am to 1pm: if borrowing the end's am/pm puts the
    // start after the end, the start must be in the other half of the day.
    if (!startMeridiem && start !== null && end !== null && start > end) {
      start = toMinutes(startHour, startMinute, endMeridiem.toLowerCase().startsWith("p") ? "am" : "pm");
    }
    return start !== null && end !== null ? { start: formatTime(start), end: formatTime(end) } : null;
  }

  /**
   * A range written with no am/pm at all ("6-8", "11-1", "3:00-4:30").
   * @returns {{ start: string, end: string, guessed: string } | null}
   */
  function bareRangeFrom(startHour, startMinute, endHour, endMinute, text, written) {
    const from = Number(startHour);
    const to = Number(endHour);
    if (from < 1 || from > 12 || to < 1 || to > 12 || from === to) return null;
    let startMeridiem;
    let endMeridiem;
    if (to < from) {
      // Crosses noon: 11-1, 10-4.
      startMeridiem = from === 12 ? "pm" : "am";
      endMeridiem = "pm";
    } else {
      startMeridiem = guessMeridiem(from, text);
      endMeridiem = startMeridiem === "am" && to === 12 ? "pm" : startMeridiem;
    }
    const start = toMinutes(startHour, startMinute, startMeridiem);
    const end = toMinutes(endHour, endMinute, endMeridiem);
    return start !== null && end !== null ? { start: formatTime(start), end: formatTime(end), guessed: written } : null;
  }

  // British-style dotted times ("7.30pm", "7.30–9.30pm", "7.30 to 9pm"), read only beside am/pm so prices
  // ("£7.50") and decimals stay as they are.
  const DOTTED_TIME = new RegExp(
    `\\b(\\d{1,2})\\.(\\d{2})(?=\\s*(?:${MERIDIEM_PATTERN}|${RANGE_SEPARATOR}\\s*\\d{1,2}(?:[.:]\\d{2})?\\s*${MERIDIEM_PATTERN}))`,
    "gi"
  );
  /** @param {string} text */
  const withColonTimes = (text) => text.replace(DOTTED_TIME, "$1:$2");

  /**
   * Finds a start (and, if written, end) time.
   *
   * Handles "7-9pm", "7:30 PM – 9 PM", "11 to 1pm", "18:00-20:00",
   * "between 9 and 11 am", "noon–2pm", single times with a colon or am/pm,
   * "noon", and times without am/pm after a date or "at" ("at 7", "6-8").
   * Bare numbers like "16" are ignored so day-of-month digits aren't
   * mistaken for times.
   *
   * @param {string} text
   * @returns {{ start: string|null, end: string|null, guessed?: string|null }}
   *   `guessed` holds the text whose am/pm was guessed, so the card can ask the user to check it
   */
  function findTimeRange(text) {
    let match;
    text = withColonTimes(text);

    const fromNoon = new RegExp(
      `\\b(noon|midnight)\\s*${RANGE_SEPARATOR}\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(?:${MERIDIEM_PATTERN})?`,
      "i"
    );
    if ((match = text.match(fromNoon))) {
      const end = toMinutes(match[2], match[3], match[4] ?? (match[1].toLowerCase() === "noon" ? "pm" : "am"));
      if (end !== null) return { start: match[1].toLowerCase() === "noon" ? "12:00" : "00:00", end: formatTime(end) };
    }

    const between = new RegExp(
      `\\bbetween\\s+(\\d{1,2})(?::(\\d{2}))?\\s*(?:${MERIDIEM_PATTERN})?\\s+and\\s+(\\d{1,2})(?::(\\d{2}))?\\s*${MERIDIEM_PATTERN}`,
      "i"
    );
    if ((match = text.match(between))) {
      const range = twelveHourRangeFrom(match);
      if (range) return range;
    }

    const twelveHourRange = new RegExp(
      `\\b(\\d{1,2})(?::(\\d{2}))?\\s*(?:${MERIDIEM_PATTERN})?\\s*${RANGE_SEPARATOR}\\s*` +
        `(\\d{1,2})(?::(\\d{2}))?\\s*${MERIDIEM_PATTERN}`,
      "i"
    );
    if ((match = text.match(twelveHourRange))) {
      const range = twelveHourRangeFrom(match);
      if (range) return range;
    }

    if ((match = text.match(/\b(\d{1,2}):(\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}):(\d{2})\b/))) {
      if (isTwentyFourHour(match[1]) || isTwentyFourHour(match[3])) {
        const start = toMinutes(match[1], match[2]);
        const end = toMinutes(match[3], match[4]);
        if (start !== null && end !== null) return { start: formatTime(start), end: formatTime(end) };
      } else {
        const range = bareRangeFrom(match[1], match[2], match[3], match[4], text, match[0]);
        if (range) return range;
      }
    }

    const twelveHourSingle = new RegExp(`\\b(\\d{1,2})(?::(\\d{2}))?\\s*${MERIDIEM_PATTERN}`, "i");
    if ((match = text.match(twelveHourSingle))) {
      const start = toMinutes(match[1], match[2], match[3]);
      if (start !== null) return { start: formatTime(start), end: null };
    }

    const bareRange = findBareRange(text);
    if (bareRange) return bareRange;

    if ((match = text.match(/\b(\d{1,2}):(\d{2})\b/))) {
      if (isTwentyFourHour(match[1])) {
        const start = toMinutes(match[1], match[2]);
        if (start !== null) return { start: formatTime(start), end: null };
      } else {
        const hour = Number(match[1]);
        const start = hour >= 1 && hour <= 12 ? toMinutes(match[1], match[2], guessMeridiem(hour, text)) : null;
        if (start !== null) return { start: formatTime(start), end: null, guessed: match[0] };
      }
    }

    if (/\bnoon\b/i.test(text)) return { start: "12:00", end: null };
    if (/\bmidnight\b/i.test(text)) return { start: "00:00", end: null };

    // "at 7", "@ 8": an hour on its own after "at".
    const bareHour =
      /\b(?:at|@)\s*(\d{1,2})\b(?!\s*(?::|\d|%|\/|\.\d|(?:st|nd|rd|th|people|persons|min|mins|minutes|hours|hrs|pm|am|p\.m|a\.m)\b))/i;
    if ((match = text.match(bareHour))) {
      const hour = Number(match[1]);
      if (hour >= 1 && hour <= 12) {
        return {
          start: formatTime(toMinutes(match[1], "0", guessMeridiem(hour, text))),
          end: null,
          guessed: match[0].trim(),
        };
      }
    }

    return { start: null, end: null };
  }

  /**
   * "6-8" or "11–1" with no am/pm and no colon, but not dates such as
   * "Nov 25–29", "16-18 October", or "10/16-10/18".
   * @param {string} text
   */
  function findBareRange(text) {
    const pattern = /(^|[^\d/.:])(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})(?![\d/:.%]|\s*(?:am|pm|a\.m|p\.m)\b)/gi;
    const monthBefore = new RegExp(`${MONTH_PATTERN}\\s*$`, "i");
    const monthAfter = new RegExp(`^\\s*(?:of\\s+)?${MONTH_PATTERN}`, "i");
    for (const match of text.matchAll(pattern)) {
      const index = match.index + match[1].length;
      const before = text.slice(Math.max(0, index - 12), index);
      const after = text.slice(index + match[0].length - match[1].length);
      if (monthBefore.test(before) || monthAfter.test(after)) continue;
      const range = bareRangeFrom(match[2], "0", match[3], "0", text, match[0].slice(match[1].length).trim());
      if (range) return range;
    }
    return null;
  }

  /**
   * A span with a time on each end: "Oct 17 9:00 AM – Oct 18 5:00 PM".
   * @param {string} text
   * @param {Date} [now]
   * @returns {{ start: Date, startTime: string, end: Date, endTime: string } | null}
   */
  function findDateTimeSpan(text, now = new Date()) {
    const day = `${MONTH_PATTERN}\\s+(\\d{1,2})${ORDINAL}(?:,?\\s*(\\d{4}))?`;
    const time = `(\\d{1,2})(?::(\\d{2}))?\\s*${MERIDIEM_PATTERN}`;
    const pattern = new RegExp(
      `\\b${day},?\\s+(?:at\\s+|@\\s*)?${time}\\s*(?:-|–|—|to|until|till)\\s*(?:${WEEKDAY_PATTERN},?\\s+)?${day},?\\s+(?:at\\s+|@\\s*)?${time}`,
      "i"
    );
    const match = text.match(pattern);
    if (!match) return null;
    const [, month1, day1, year1, hour1, minute1, meridiem1, , month2, day2, year2, hour2, minute2, meridiem2] = match;
    const start = buildDate(monthIndexFromName(month1), Number(day1), year1 ?? year2, now);
    const startMinutes = toMinutes(hour1, minute1, meridiem1);
    const endMinutes = toMinutes(hour2, minute2, meridiem2);
    const span = completeSpan(start, monthIndexFromName(month2), Number(day2), year2);
    if (!span || startMinutes === null || endMinutes === null) return null;
    return { start: span.start, startTime: formatTime(startMinutes), end: span.end, endTime: formatTime(endMinutes) };
  }

  const api = {
    MONTH_PATTERN,
    WEEKDAY_PATTERN,
    WEEKDAY_ABBREVIATIONS,
    formatIsoDate,
    parseIsoDate,
    addDays,
    daysBetween,
    findDate,
    findDateRange,
    findDateTimeSpan,
    findTimeRange,
    prefersDayFirst,
    setDayFirst,
    withDateOrder,
    withColonTimes,
    addMinutes,
    minutesBetween,
    shiftDateTime,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).dateParser = api;
})(globalThis);
