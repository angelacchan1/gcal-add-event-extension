/**
 * Repeating events: spotting them in text ("every Tuesday", "first Friday of
 * every month"), describing them, and turning them into the RRULE that
 * Google Calendar's create-event link accepts. Pure logic, no DOM.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./date-parser.js")} */
  const dateParser = load("dateParser", "./date-parser.js");
  /** @type {typeof import("./time-zones.js")} */
  const timeZones = load("timeZones", "./time-zones.js");

  // RepeatRule is declared in src/types.d.ts.

  const FREQUENCIES = Object.freeze(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]);
  const DAY_CODES = Object.freeze(["SU", "MO", "TU", "WE", "TH", "FR", "SA"]);
  const WEEKDAY_CODES = Object.freeze(["MO", "TU", "WE", "TH", "FR"]);
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MAX_INTERVAL = 99;

  const ORDINAL_VALUES = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, last: -1 };
  const ORDINAL_WORDS = { 1: "first", 2: "second", 3: "third", 4: "fourth", "-1": "last" };
  const NUMBER_WORDS = {
    other: 2,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    twelve: 12,
  };
  const FREQ_BY_UNIT = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" };

  const DAY_WORD =
    "(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)";
  // Plurals only count in full ("Tuesdays"), so "Suns game" or "SATs prep" never repeat.
  const FULL_DAY_WORD = "(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)";
  const LIST_JOINER = "\\s*(?:,|/|&|\\+|and)\\s*";
  const ORDINAL_WORD = "(first|second|third|fourth|last|1st|2nd|3rd|4th)";
  const NUMBER_WORD = "(other|\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|twelve)";

  const PATTERNS = {
    nthWeekdayOfMonth: new RegExp(
      `\\b${ORDINAL_WORD}\\s+(${DAY_WORD})s?\\s+(?:of\\s+)?(?:every|each|the|a)\\s+month\\b`,
      "i"
    ),
    nthWeekdayPlural: new RegExp(`\\b(?:every\\s+)?${ORDINAL_WORD}\\s+(${FULL_DAY_WORD})s\\b`, "i"),
    everyNthWeekday: new RegExp(`\\bevery\\s+${ORDINAL_WORD}\\s+(${DAY_WORD})\\b`, "i"),
    // Schedules: "Mon/Wed/Fri", "Tue/Thu".
    slashDayList: new RegExp(`\\b(${DAY_WORD}(?:\\s*\\/\\s*${DAY_WORD}){1,6})\\b`, "i"),
    // "meets Tues and Thurs": a list of days after a word that means "regularly", or of abbreviated days.
    // (Plain "Saturday and Sunday" is left alone: that's usually a two-day event, not a weekly one.)
    meetsDayList: new RegExp(
      `\\b(?:meets?|held|practices?|classes|sessions|open)\\s+(?:on\\s+)?(${DAY_WORD}\\b\\.?(?:${LIST_JOINER}${DAY_WORD}\\b\\.?)+)`,
      "i"
    ),
    abbreviatedDayList:
      /\b((?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\.?(?:\s*(?:,|&|\+|and)\s*(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b\.?)+)/i,
    // Course-schedule codes: MWF, TTh/TuTh, and TR before a time.
    dayCodes: /\b(MWF|TTh|TuTh)\b|\b(TR)(?=\s+\d)/,
    weekdays: /\b(?:every\s+weekday|weekdays|mon(?:day)?\s*(?:-|–|—|to|through|thru)\s*fri(?:day)?)\b/i,
    weekends: /\b(?:every\s+weekend|weekends)\b/i,
    everyDayList: new RegExp(
      `\\b(?:every|each)\\s+(other\\s+)?(${DAY_WORD}\\b\\.?(?:${LIST_JOINER}${DAY_WORD}\\b\\.?)*)`,
      "i"
    ),
    pluralDayList: new RegExp(`\\b(${FULL_DAY_WORD}s\\b(?:${LIST_JOINER}${FULL_DAY_WORD}s\\b)*)`, "i"),
    everyNUnits: new RegExp(`\\bevery\\s+${NUMBER_WORD}\\s+(day|week|month|year)s?\\b`, "i"),
    biweekly: /\b(?:bi-?weekly|fortnightly)\b/i,
    everyUnit: /\b(?:every|each)\s+(day|week|month|year)\b/i,
    // Adverbs only count when they read as a schedule ("meets weekly", "daily at 7"),
    // so names like "The Daily Sun" or "weekly newsletter" don't make an event repeat.
    adverb:
      /\b(daily|weekly|monthly|yearly|annually)\b(?=\s*(?:$|[.,;:!)\]–—-]|at\b|from\b|on\b|@|\d|starting\b|until\b|through\b|beginning\b|for\b|this\b|in\b))/im,
    // "until Dec 5", "through 12/5", "ending next Friday": the date that ends the repeat.
    until: new RegExp(
      "\\b(?:until|till|til|through|thru|ending|ends(?:\\s+on)?)\\s+(?:the\\s+)?(" +
        [
          `${dateParser.MONTH_PATTERN}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s*\\d{4})?`,
          `\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${dateParser.MONTH_PATTERN}(?:,?\\s*\\d{4})?`,
          "\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b",
          "\\d{4}-\\d{2}-\\d{2}\\b",
          `(?:next\\s+)?${dateParser.WEEKDAY_PATTERN}`,
          // "through November": the end of that month
          `(?:the\\s+end\\s+of\\s+)?${dateParser.MONTH_PATTERN}(?!\\s*\\d)`,
        ].join("|") +
        ")",
      "i"
    ),
    forSpan: new RegExp(`\\bfor\\s+${NUMBER_WORD.replace("other|", "")}\\s+(day|week|month)s?\\b`, "i"),
  };

  /** @param {string} word e.g. "Tues" → "TU" */
  const dayCodeFromWord = (word) =>
    DAY_CODES[dateParser.WEEKDAY_ABBREVIATIONS.indexOf(word.replace(/\./g, "").slice(0, 3).toLowerCase())];

  /** @param {string} isoDate */
  const dayCodeOf = (isoDate) => DAY_CODES[dateParser.parseIsoDate(isoDate).getDay()];

  /** @param {string} word "other", "3", "three" */
  const numberFromWord = (word) => NUMBER_WORDS[word.toLowerCase()] ?? Number(word);

  /** @param {string} list "Tue, Thu & Sat" */
  function dayCodesInList(list) {
    const codes = (list.match(new RegExp(DAY_WORD, "gi")) ?? []).map(dayCodeFromWord).filter(Boolean);
    return DAY_CODES.filter((code) => codes.includes(code)); // dedupe, calendar order
  }

  /**
   * @param {"DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY"} freq
   * @param {{ interval?: number, byDay?: string[] }} [options]
   * @returns {RepeatRule}
   */
  const rule = (freq, { interval = 1, byDay = [] } = {}) => ({ freq, interval, byDay, until: "" });

  /**
   * @param {string} text
   * @returns {RepeatRule|null} the repeat pattern, before any end date is applied
   */
  function findPattern(text) {
    let match;
    if (
      (match = text.match(PATTERNS.nthWeekdayOfMonth)) ||
      (match = text.match(PATTERNS.nthWeekdayPlural)) ||
      (match = text.match(PATTERNS.everyNthWeekday))
    ) {
      return rule("MONTHLY", { byDay: [`${ORDINAL_VALUES[match[1].toLowerCase()]}${dayCodeFromWord(match[2])}`] });
    }
    if (PATTERNS.weekdays.test(text)) return rule("WEEKLY", { byDay: [...WEEKDAY_CODES] });
    if (PATTERNS.weekends.test(text)) return rule("WEEKLY", { byDay: ["SU", "SA"] });
    if ((match = text.match(PATTERNS.everyDayList))) {
      return rule("WEEKLY", { interval: match[1] ? 2 : 1, byDay: dayCodesInList(match[2]) });
    }
    if ((match = text.match(PATTERNS.slashDayList))) return rule("WEEKLY", { byDay: dayCodesInList(match[1]) });
    if ((match = text.match(PATTERNS.meetsDayList)) || (match = text.match(PATTERNS.abbreviatedDayList))) {
      return rule("WEEKLY", { byDay: dayCodesInList(match[1]) });
    }
    if ((match = text.match(PATTERNS.dayCodes))) {
      return rule("WEEKLY", { byDay: (match[1] ?? match[2]) === "MWF" ? ["MO", "WE", "FR"] : ["TU", "TH"] });
    }
    if ((match = text.match(PATTERNS.pluralDayList))) return rule("WEEKLY", { byDay: dayCodesInList(match[1]) });
    if ((match = text.match(PATTERNS.everyNUnits))) {
      const interval = numberFromWord(match[1]);
      if (interval >= 1 && interval <= MAX_INTERVAL) return rule(FREQ_BY_UNIT[match[2].toLowerCase()], { interval });
    }
    if (PATTERNS.biweekly.test(text)) return rule("WEEKLY", { interval: 2 });
    if ((match = text.match(PATTERNS.everyUnit))) return rule(FREQ_BY_UNIT[match[1].toLowerCase()]);
    if ((match = text.match(PATTERNS.adverb))) {
      const word = match[1].toLowerCase();
      return rule(word === "annually" ? "YEARLY" : word.toUpperCase());
    }
    return null;
  }

  /** "Mon through Fri" names the days, not an end date. */
  const withoutWeekdayRange = (text) => text.replace(PATTERNS.weekdays, " ");

  /**
   * Removes "until Dec 5" so the repeat's end isn't mistaken for the start date.
   * @param {string} text
   * @returns {string}
   */
  function withoutRepeatEnd(text) {
    return withoutWeekdayRange(String(text ?? "")).replace(new RegExp(PATTERNS.until.source, "gi"), " ");
  }

  /**
   * "November" or "the end of November" → the last day of the coming November.
   * @param {string} text
   * @param {Date} now
   * @returns {Date|null}
   */
  function endOfNamedMonth(text, now) {
    const name = text
      .replace(/^the\s+end\s+of\s+/i, "")
      .replace(/\.$/, "")
      .slice(0, 3)
      .toLowerCase();
    const monthIndex = MONTH_NAMES.findIndex((month) => month.toLowerCase() === name);
    if (monthIndex === -1) return null;
    const year = monthIndex < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear();
    return new Date(year, monthIndex + 1, 0);
  }

  /**
   * Finds how an event repeats, including "until Dec 5" or "for 6 weeks".
   * Call `finishRule` once the start date is known to settle a "for N weeks" end.
   *
   * @param {string} text
   * @param {Date} [now]
   * @returns {(RepeatRule & { span?: { count: number, unit: string } }) | null}
   */
  function findRecurrence(text, now = new Date()) {
    const source = String(text ?? "");
    const found = findPattern(source);
    if (!found) return null;

    const untilMatch = withoutWeekdayRange(source).match(PATTERNS.until);
    const untilDate = untilMatch
      ? (dateParser.findDate(untilMatch[1], now) ?? endOfNamedMonth(untilMatch[1], now))
      : null;
    if (untilDate) return { ...found, until: dateParser.formatIsoDate(untilDate) };

    const spanMatch = source.match(PATTERNS.forSpan);
    if (spanMatch) {
      const count = numberFromWord(spanMatch[1]);
      if (count >= 1 && count <= MAX_INTERVAL) return { ...found, span: { count, unit: spanMatch[2].toLowerCase() } };
    }
    return found;
  }

  /**
   * @param {string} isoDate
   * @returns {{ ordinal: number, code: string }} e.g. 2026-10-16 → second Friday (2, "FR")
   */
  function weekdayOfMonth(isoDate) {
    const date = dateParser.parseIsoDate(isoDate);
    // A 5th weekday (the 29th–31st) is always the month's last one.
    const nth = Math.ceil(date.getDate() / 7);
    return { ordinal: nth === 5 ? -1 : nth, code: DAY_CODES[date.getDay()] };
  }

  /**
   * @param {string} byDayEntry e.g. "1FR", "-1MO"
   * @returns {{ ordinal: number, code: string } | null}
   */
  function parseNthDay(byDayEntry) {
    const match = /^(-?\d)([A-Z]{2})$/.exec(byDayEntry);
    return match ? { ordinal: Number(match[1]), code: match[2] } : null;
  }

  /**
   * Date of e.g. the first Friday (ordinal 1) or last Monday (ordinal -1) of a month.
   * @returns {string|null} YYYY-MM-DD, or null when the month has no such day (a 5th Friday)
   */
  function nthWeekdayInMonth(year, monthIndex, ordinal, code) {
    const weekday = DAY_CODES.indexOf(code);
    if (ordinal === -1) {
      const last = new Date(year, monthIndex + 1, 0);
      return dateParser.formatIsoDate(new Date(year, monthIndex, last.getDate() - ((last.getDay() - weekday + 7) % 7)));
    }
    const firstMatch = 1 + ((weekday - new Date(year, monthIndex, 1).getDay() + 7) % 7);
    const date = new Date(year, monthIndex, firstMatch + (ordinal - 1) * 7);
    return date.getMonth() === monthIndex ? dateParser.formatIsoDate(date) : null;
  }

  /**
   * Moves a start date forward to the rule's first occurrence, so an event
   * that says "every Tuesday" starts on a Tuesday.
   *
   * @param {RepeatRule} repeat
   * @param {string} isoDate YYYY-MM-DD
   * @returns {string} YYYY-MM-DD
   */
  function firstOccurrenceOnOrAfter(repeat, isoDate) {
    if (repeat.freq === "WEEKLY" && repeat.byDay.length > 0) {
      for (let offset = 0; offset < 7; offset += 1) {
        const candidate = dateParser.addDays(isoDate, offset);
        if (repeat.byDay.includes(dayCodeOf(candidate))) return candidate;
      }
    }
    const nth = repeat.freq === "MONTHLY" && repeat.byDay.length === 1 ? parseNthDay(repeat.byDay[0]) : null;
    if (nth) {
      const start = dateParser.parseIsoDate(isoDate);
      for (let monthOffset = 0; monthOffset < 12; monthOffset += 1) {
        const candidate = nthWeekdayInMonth(start.getFullYear(), start.getMonth() + monthOffset, nth.ordinal, nth.code);
        if (candidate && candidate >= isoDate) return candidate;
      }
    }
    return isoDate;
  }

  /**
   * Settles "for N weeks" into an end date and drops working fields.
   * @param {RepeatRule & { span?: { count: number, unit: string } }} repeat
   * @param {string} startIso YYYY-MM-DD
   * @returns {RepeatRule}
   */
  function finishRule(repeat, startIso) {
    const { span, ...clean } = repeat;
    if (!span || clean.until) return clean;
    let end;
    if (span.unit === "month") {
      const start = dateParser.parseIsoDate(startIso);
      end = dateParser.formatIsoDate(new Date(start.getFullYear(), start.getMonth() + span.count, start.getDate()));
    } else {
      end = dateParser.addDays(startIso, span.count * (span.unit === "week" ? 7 : 1));
    }
    return { ...clean, until: dateParser.addDays(end, -1) };
  }

  /**
   * Weekly rules with no listed days repeat on the start's weekday.
   * @param {RepeatRule} repeat
   * @param {string} startIso
   */
  function effectiveDays(repeat, startIso) {
    if (repeat.freq === "WEEKLY" && repeat.byDay.length === 0 && startIso) return [dayCodeOf(startIso)];
    return repeat.byDay;
  }

  /**
   * Plain-English summary, e.g. "Weekly on Tuesday" or "Monthly on the first Friday".
   * @param {RepeatRule} repeat
   * @param {string} startIso YYYY-MM-DD
   * @returns {string}
   */
  function describeRecurrence(repeat, startIso) {
    const every = (unit, plural) => (repeat.interval === 1 ? unit : `Every ${repeat.interval} ${plural}`);
    const date = startIso ? dateParser.parseIsoDate(startIso) : null;
    const days = effectiveDays(repeat, startIso);

    switch (repeat.freq) {
      case "DAILY":
        return every("Daily", "days");
      case "WEEKLY": {
        if (repeat.interval === 1 && days.join() === WEEKDAY_CODES.join()) return "Every weekday (Mon–Fri)";
        const names =
          days.length === 1
            ? DAY_NAMES[DAY_CODES.indexOf(days[0])]
            : days.map((code) => DAY_NAMES[DAY_CODES.indexOf(code)].slice(0, 3)).join(", ");
        return `${every("Weekly", "weeks")} on ${names || "the same day"}`;
      }
      case "MONTHLY": {
        const nth = days.length === 1 ? parseNthDay(days[0]) : null;
        const on = nth
          ? `the ${ORDINAL_WORDS[nth.ordinal]} ${DAY_NAMES[DAY_CODES.indexOf(nth.code)]}`
          : `day ${date ? date.getDate() : "1"}`;
        return `${every("Monthly", "months")} on ${on}`;
      }
      case "YEARLY":
        return `${every("Yearly", "years")}${date ? ` on ${MONTH_NAMES[date.getMonth()]} ${date.getDate()}` : ""}`;
      default:
        return "Custom";
    }
  }

  /**
   * @param {RepeatRule|null} a
   * @param {RepeatRule|null} b
   * @param {string} startIso
   */
  function samePattern(a, b, startIso) {
    if (!a || !b) return a === b;
    return (
      a.freq === b.freq &&
      a.interval === b.interval &&
      effectiveDays(a, startIso).join() === effectiveDays(b, startIso).join()
    );
  }

  /**
   * A key for the shape of a rule that ignores which weekday it lands on, so
   * "Weekly on Tuesday" can follow the event when its date moves to a Wednesday.
   * @param {RepeatRule|null} repeat
   * @returns {string}
   */
  function kindOf(repeat) {
    if (!repeat) return "none";
    let days = "date";
    if (repeat.freq === "WEEKLY") days = repeat.byDay.length <= 1 ? "one-day" : repeat.byDay.join(",");
    else if (repeat.byDay.length === 1 && parseNthDay(repeat.byDay[0])) days = "nth-weekday";
    return `${repeat.freq}/${repeat.interval}/${days}`;
  }

  /**
   * Choices for the card's "Repeats" menu, based on the start date (like
   * Google Calendar's own menu). A parsed pattern that isn't one of the
   * presets is added so it stays selectable.
   *
   * @param {string} startIso YYYY-MM-DD ("" when no date yet)
   * @param {RepeatRule|null} [current]
   * @returns {Array<{ rule: RepeatRule|null, label: string }>}
   */
  function recurrenceOptions(startIso, current = null) {
    const presets = [rule("DAILY")];
    if (startIso) {
      const code = dayCodeOf(startIso);
      const { ordinal } = weekdayOfMonth(startIso);
      presets.push(
        rule("WEEKLY", { byDay: [code] }),
        rule("WEEKLY", { byDay: [...WEEKDAY_CODES] }),
        rule("WEEKLY", { interval: 2, byDay: [code] }),
        rule("MONTHLY"),
        rule("MONTHLY", { byDay: [`${ordinal}${code}`] }),
        rule("YEARLY")
      );
    } else {
      presets.push(rule("WEEKLY"), rule("MONTHLY"), rule("YEARLY"));
    }

    const options = [null, ...presets];
    if (current && !presets.some((preset) => samePattern(preset, current, startIso))) {
      options.splice(1, 0, { ...current, until: "" });
    }
    return options.map((option) => ({
      rule: option,
      label: option ? describeRecurrence(option, startIso) : "Doesn't repeat",
    }));
  }

  /**
   * @param {RepeatRule|null|undefined} repeat
   * @param {string} startIso
   * @returns {string[]} problems to show; empty when fine
   */
  function validateRecurrence(repeat, startIso) {
    if (!repeat) return [];
    const problems = [];
    const validDay = (entry) => DAY_CODES.includes(entry) || Boolean(parseNthDay(entry));
    if (
      !FREQUENCIES.includes(repeat.freq) ||
      !Number.isInteger(repeat.interval) ||
      repeat.interval < 1 ||
      repeat.interval > MAX_INTERVAL ||
      !Array.isArray(repeat.byDay) ||
      !repeat.byDay.every(validDay)
    ) {
      problems.push("Pick how the event repeats.");
    }
    if (repeat.until && !/^\d{4}-\d{2}-\d{2}$/.test(repeat.until)) problems.push("Pick a valid repeat end date.");
    else if (repeat.until && startIso && repeat.until < startIso)
      problems.push("The repeat end date is before the event starts.");
    return problems;
  }

  /** @param {Date} date → YYYYMMDDTHHMMSSZ */
  const utcStamp = (date) =>
    date
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");

  /**
   * Builds the RRULE for Google Calendar's `recur` parameter.
   * The end date is inclusive: a timed event's UNTIL is the last second of
   * that day in the event's own time zone, as RFC 5545 requires (UTC form).
   *
   * @param {RepeatRule} repeat
   * @param {{ date: string, allDay: boolean, timeZone: string }} event
   * @returns {string} e.g. "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261206T045959Z"
   */
  function toRRule(repeat, { date, allDay, timeZone }) {
    const parts = [`FREQ=${repeat.freq}`];
    if (repeat.interval > 1) parts.push(`INTERVAL=${repeat.interval}`);
    const days = effectiveDays(repeat, date);
    if (days.length > 0) parts.push(`BYDAY=${days.join(",")}`);
    if (repeat.until) {
      parts.push(
        allDay
          ? `UNTIL=${repeat.until.replace(/-/g, "")}`
          : `UNTIL=${utcStamp(timeZones.zonedTimeToUtc(repeat.until, "23:59:59", timeZone))}`
      );
    }
    return `RRULE:${parts.join(";")}`;
  }

  const api = {
    findRecurrence,
    withoutRepeatEnd,
    finishRule,
    firstOccurrenceOnOrAfter,
    describeRecurrence,
    recurrenceOptions,
    samePattern,
    kindOf,
    validateRecurrence,
    toRRule,
    weekdayOfMonth,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).recurrence = api;
})(globalThis);
