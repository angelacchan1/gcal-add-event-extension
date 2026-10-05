/**
 * Turns the text captured from a page into draft calendar events.
 * Pure logic: no DOM, no Chrome APIs.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./date-parser.js")} */
  const dateParser = load("dateParser", "./date-parser.js");
  /** @type {typeof import("./time-zones.js")} */
  const timeZones = load("timeZones", "./time-zones.js");
  /** @type {typeof import("./recurrence.js")} */
  const recurrence = load("recurrence", "./recurrence.js");

  const DEFAULT_DURATION_MINUTES = 60;
  const MAX_TITLE_LENGTH = 120;
  const MAX_EVENTS = 10;

  const LOCATION_LABEL = /^\s*(?:location|where|venue|place|address|room)\s*[:\-–]\s*(.+)$/i;
  const STREET_ADDRESS =
    /\b\d{1,5}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|place|pl|court|ct)\b/i;
  const MEETING_LINK = /\S*(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com)\S*/i;
  const PIN_PREFIX = /^(?:@|📍)\s*/u;
  const PIN_IN_LINE = /📍\s*([^·|•\n]+)/u;
  // Flyer lines often join parts with dots or bars: "Fall Mixer · Fri, Oct 16 · 7pm".
  const PART_SEPARATOR = /\s+[·|•—–]\s+|\s+-\s+/;
  const FIELD_LABEL = /^\s*(?:when|date|time|location|where|venue|address|room)\s*:/i;
  const TITLE_LABEL = /^\s*(?:event|title|what)\s*:\s*/i;
  // Dates on these lines are about the event (deadlines, ticket sales, posts), not when it happens.
  const SIDE_DATE_LINE =
    /\b(?:rsvp|register|registration|deadline|due|submit|tickets?|sign[- ]?ups?|apply|applications?|early[- ]bird|on sale|posted|updated|published|edited)\b/i;

  // Words that can surround a title on a flyer line ("Fall Mixer — Fri, Oct 16 · 7pm").
  // Month names alone are ambiguous ("March for Science"), so they only count next to a number.
  const MONTH_TOKEN = new RegExp(`^${dateParser.MONTH_PATTERN}$`, "i");
  const NUMBER_TOKEN = /^\d{1,4}$/;
  const STRONG_DATE_TOKEN = new RegExp(
    [
      "^\\d{1,2}(?::\\d{2})?(?:am|pm|a\\.m\\.|p\\.m\\.)$",
      "^\\d{1,2}(?::\\d{2})?(?:am|pm)?[-–—]\\d{1,2}(?::\\d{2})?(?:am|pm)$",
      "^\\d{1,2}:\\d{2}(?:[-–—]\\d{1,2}:\\d{2})?$",
      "^\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?$",
      "^\\d{4}-\\d{2}-\\d{2}$",
      "^\\d{1,2}(?:st|nd|rd|th)$",
      "^(?:am|pm|a\\.m\\.|p\\.m\\.|noon|midnight|today|tonight|tomorrow)$",
    ].join("|"),
    "i"
  );
  const WEAK_DATE_TOKEN = new RegExp(
    `^(?:${dateParser.WEEKDAY_PATTERN}|(?:sun|mon|tues|wednes|thurs|fri|satur)days|[-–—·|@&/]+|at|on|from|to|until|till|through|thru|every|each|this|next|and|the|of|for|starting|beginning|daily|weekly|monthly|biweekly|other|days|weeks|months|et|est|edt|ct|cst|cdt|mt|mst|mdt|pt|pst|pdt|utc|gmt)$`,
    "i"
  );

  /**
   * @typedef {Object} EventDraft
   * @property {string} title
   * @property {string} date      start date, YYYY-MM-DD, or "" if none was found
   * @property {string} startTime HH:MM, or "" for all-day
   * @property {string} endDate   YYYY-MM-DD (same as `date` unless it spans days)
   * @property {string} endTime   HH:MM, or "" for all-day
   * @property {boolean} allDay
   * @property {string} timeZone  IANA zone the times are written in, or "" for the user's own
   * @property {string} location
   * @property {string} details   the original captured text
   * @property {import("./recurrence.js").RepeatRule|null} repeat
   */

  /**
   * Splits text into trimmed, non-empty lines.
   * @param {string} text
   * @returns {string[]}
   */
  function toLines(text) {
    return text
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /** @param {unknown} rawText */
  const normalize = (rawText) =>
    String(rawText ?? "")
      .replace(/\u00a0/g, " ")
      .trim();

  /**
   * Picks the most likely location: an explicit "Location:" label first,
   * then a pin/@ prefix, a street address, or a video-call link.
   * @param {string[]} lines
   * @returns {string}
   */
  function findLocation(lines) {
    for (const line of lines) {
      const labelled = line.match(LOCATION_LABEL);
      if (labelled) return labelled[1].trim();
    }
    for (const line of lines) {
      if (/^(?:@|📍)\s*\S/u.test(line)) return line.replace(PIN_PREFIX, "").trim();
      const pin = line.match(PIN_IN_LINE);
      if (pin) return pin[1].trim();
      if (STREET_ADDRESS.test(line)) return line;
      const link = line.match(MEETING_LINK);
      if (link) return link[0];
    }
    return "";
  }

  /**
   * True when a line carries nothing but date/time words and punctuation,
   * so it would make a poor title ("Fri, Oct 16 · 7-9pm").
   * @param {string} line
   * @returns {boolean}
   */
  function isOnlyDateOrTime(line) {
    const leftover = line
      .replace(new RegExp(dateParser.MONTH_PATTERN, "gi"), "")
      .replace(new RegExp(dateParser.WEEKDAY_PATTERN, "gi"), "")
      .replace(/\b(?:am|pm|a\.m\.|p\.m\.|today|tonight|tomorrow|noon|at|from|to|until|st|nd|rd|th)\b/gi, "")
      .replace(/[\d:/,.\-–—·|\s]/g, "");
    return leftover.length < 3;
  }

  /**
   * @param {string} token
   * @returns {"strong"|"month"|"number"|"weak"|"word"}
   */
  function classifyToken(token) {
    let bare = token.replace(/^[([{"'“]+|[)\]}"'”,;:!]+$/g, "");
    if (!/^[ap]\.m\.$/i.test(bare)) bare = bare.replace(/\.$/, "");
    if (!bare) return "weak";
    if (STRONG_DATE_TOKEN.test(bare)) return "strong";
    if (MONTH_TOKEN.test(bare)) return "month";
    if (NUMBER_TOKEN.test(bare)) return "number";
    return WEAK_DATE_TOKEN.test(bare) ? "weak" : "word";
  }

  /**
   * Counts how many tokens at one end of a title are date/time words, but only
   * when that run holds a real date or time: "Taco Tuesday" and "Top 10" keep their names.
   * @param {string[]} tokens
   * @returns {number}
   */
  function dateRunLength(tokens) {
    const kinds = [];
    for (const token of tokens) {
      const kind = classifyToken(token);
      if (kind === "word") break;
      kinds.push(kind);
    }
    const isDate = kinds.includes("strong") || (kinds.includes("month") && kinds.includes("number"));
    return isDate ? kinds.length : 0;
  }

  /**
   * Removes a date/time at the start or end of a title:
   * "Fall Mixer — Fri, Oct 16 · 7pm" → "Fall Mixer", "Oct 16: Hack Night" → "Hack Night".
   * @param {string} title
   * @returns {string}
   */
  function stripDateFromTitle(title) {
    const tokens = title.split(/\s+/).filter(Boolean);
    const end = tokens.length - dateRunLength([...tokens].reverse());
    const start = dateRunLength(tokens.slice(0, end));
    const trimmed = tokens
      .slice(start, end)
      .join(" ")
      .replace(/^[\s,;:·|@\-–—]+|[\s,;:·|@\-–—(]+$/g, "");
    return trimmed.length >= 2 ? trimmed : title;
  }

  /**
   * Picks the first line that reads like a name for the event.
   * @param {string[]} lines
   * @param {string} location
   * @returns {string}
   */
  function findTitle(lines, location) {
    const isTitleLike = (text) =>
      !isOnlyDateOrTime(text) && !FIELD_LABEL.test(text) && text !== location && !SIDE_DATE_LINE.test(text);
    const candidate = lines.find(isTitleLike);
    if (!candidate) return "";
    // From a line like "Mon Oct 12 · Yoga · 7am", keep the part that names the event.
    const parts = candidate.split(PART_SEPARATOR).map((part) => part.trim());
    const part =
      parts.find((text) => isTitleLike(text) && !PIN_PREFIX.test(text) && !PIN_IN_LINE.test(text)) ?? candidate;
    const title = stripDateFromTitle(part.replace(TITLE_LABEL, ""));
    return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title;
  }

  /** @param {Date} now */
  const todayIso = (now) => dateParser.formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));

  /**
   * Builds one event draft from captured text. Anything the text doesn't
   * mention is left blank for the user to fill in.
   *
   * @param {string} rawText
   * @param {Date} [now] injectable clock, for tests
   * @returns {EventDraft}
   */
  function parseEvent(rawText, now = new Date()) {
    const text = normalize(rawText);
    const lines = toLines(text);
    let repeat = recurrence.findRecurrence(text, now);
    // Read the date from lines about the event itself, skipping "RSVP by Oct 14" and the like,
    // and from text without the repeat's end ("every Tuesday until Dec 1" starts on a Tuesday).
    const eventLines = lines.filter((line) => !SIDE_DATE_LINE.test(line)).join("\n") || text;
    const whenText = repeat ? recurrence.withoutRepeatEnd(eventLines) : eventLines;

    const range = dateParser.findDateRange(whenText, now);
    const { start, end } = dateParser.findTimeRange(whenText);
    const location = findLocation(lines);

    let date = range.start ? dateParser.formatIsoDate(range.start) : "";
    let endDate = range.end ? dateParser.formatIsoDate(range.end) : "";

    if (repeat) {
      // With a repeat, a span like "Oct 16 – Dec 4" is when it repeats, not one long event.
      if (endDate && !repeat.until) repeat = { ...repeat, until: endDate };
      endDate = "";
      date = recurrence.firstOccurrenceOnOrAfter(repeat, date || todayIso(now));
      repeat = recurrence.finishRule(repeat, date);
    }

    const startTime = start ?? "";
    const endTime = end ?? (start ? dateParser.addMinutes(start, DEFAULT_DURATION_MINUTES) : "");
    endDate ||= date;
    // "10pm–2am" (or a default hour that runs past midnight) ends the next day.
    if (start && date && endDate === date && endTime <= startTime) endDate = dateParser.addDays(date, 1);

    return {
      title: findTitle(lines, location),
      date,
      startTime,
      endDate,
      endTime,
      allDay: !start,
      timeZone: timeZones.findTimeZone(whenText),
      location,
      details: text,
      repeat,
    };
  }

  /** @param {string} line */
  const hasEventDate = (line, now) => !SIDE_DATE_LINE.test(line) && dateParser.findDateRange(line, now).start !== null;

  /** @param {string} line */
  function looksLikeTitle(line, now) {
    return (
      !hasEventDate(line, now) &&
      !isOnlyDateOrTime(line) &&
      !FIELD_LABEL.test(line) &&
      !PIN_PREFIX.test(line) &&
      !STREET_ADDRESS.test(line) &&
      !MEETING_LINK.test(line)
    );
  }

  /**
   * Splits text that lists several events into one block per event. Each
   * line with an event date starts a new block, taking the title line just
   * above it along when there is one. Lines above the first event (a list
   * heading like "Upcoming events") are left out.
   *
   * @param {string[]} lines
   * @param {Date} now
   * @returns {string[][]}
   */
  function splitIntoBlocks(lines, now) {
    const dateLines = lines.flatMap((line, index) => (hasEventDate(line, now) ? [index] : []));
    if (dateLines.length < 2) return [lines];

    const starts = dateLines.map((dateLine, k) => {
      const titleLine = dateLine - 1;
      const previousDateLine = k === 0 ? -1 : dateLines[k - 1];
      return titleLine > previousDateLine && looksLikeTitle(lines[titleLine], now) ? titleLine : dateLine;
    });
    return starts.map((start, k) => lines.slice(start, starts[k + 1] ?? lines.length));
  }

  /**
   * Finds every event in the text. A selection or screenshot of a schedule
   * gives one draft per event; anything else gives exactly one draft.
   *
   * @param {string} rawText
   * @param {Date} [now]
   * @returns {EventDraft[]} at least one draft, at most MAX_EVENTS
   */
  function parseEvents(rawText, now = new Date()) {
    const text = normalize(rawText);
    const merged = [];
    for (const block of splitIntoBlocks(toLines(text), now)) {
      const draft = parseEvent(block.join("\n"), now);
      const previous = merged[merged.length - 1];
      // The same date and time again is a detail of the event before it, not a new event.
      if (
        previous &&
        previous.draft.date === draft.date &&
        (!draft.startTime || draft.startTime === previous.draft.startTime)
      ) {
        previous.lines.push(...block);
        previous.draft = parseEvent(previous.lines.join("\n"), now);
      } else {
        merged.push({ lines: [...block], draft });
      }
    }

    const events = merged.map((entry) => entry.draft).filter((draft) => draft.date);
    return events.length >= 2 ? events.slice(0, MAX_EVENTS) : [parseEvent(text, now)];
  }

  const api = { parseEvent, parseEvents, stripDateFromTitle, DEFAULT_DURATION_MINUTES, MAX_EVENTS };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventParser = api;
})(globalThis);
