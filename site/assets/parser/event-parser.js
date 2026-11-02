/**
 * Turns the text captured from a page into draft calendar events.
 * Pure logic: no DOM, no Chrome APIs. Accuracy is measured with
 * `npm run accuracy` against realistic samples.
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
  /** @type {typeof import("./event-text.js")} */
  const eventText = load("eventText", "./event-text.js");

  const DEFAULT_DURATION_MINUTES = 60;
  const MAX_EVENTS = 10;
  // A date span with daily hours ("Oct 19-20, 9am-4pm") repeats each day; longer spans are one long event.
  const MAX_DAILY_SPAN_DAYS = 14;

  // Dates on these lines are about the event (deadlines, ticket sales, posts), not when it happens.
  const SIDE_DATE_LINE =
    /\b(?:rsvp|register|registration|deadline|due|submit|tickets?|sign[- ]?ups?|apply|applications?|early[- ]bird|on sale|posted|updated|published|edited)\b/i;
  const NEXT_WEEKDAY = new RegExp(`\\bnext\\s+${dateParser.WEEKDAY_PATTERN}`, "i");
  const ANY_WEEKDAY = new RegExp(`\\b(?:next\\s+)?${dateParser.WEEKDAY_PATTERN}`, "gi");

  /** @param {string} line */
  const isSideLine = (line) => SIDE_DATE_LINE.test(line);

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

  /**
   * Lines split into sentences, so "Please RSVP by Oct 30." in a paragraph
   * doesn't hide the event's own date in the sentence before it.
   * @param {string[]} lines
   */
  const sentencesOf = (lines) => lines.flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z])/));

  /** @param {unknown} rawText */
  const normalize = (rawText) =>
    String(rawText ?? "")
      .replace(/\u00a0/g, " ")
      .trim();

  /** @param {Date} now */
  const todayIso = (now) => dateParser.formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));

  /** "18:00" → "6:00 PM", for messages. */
  function clockLabel(time) {
    const [hours, minutes] = time.split(":").map(Number);
    return `${((hours + 11) % 12) + 1}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
  }

  /** @param {string} isoDate → "Thu, Oct 15" */
  function dayLabel(isoDate) {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(
      dateParser.parseIsoDate(isoDate)
    );
  }

  /**
   * A date read as next year because the text left the year out ("October 2", already past), moved
   * to the year the text gives for that same day elsewhere ("October 2, 2026"): one event, mentioned
   * twice, as in a post that says the date in a sentence and again in a list.
   * @param {string} date ISO
   * @param {string} text where to look for the stated year
   * @param {Date} now
   * @returns {string} ISO
   */
  function withStatedYear(date, text, now) {
    if (!date || Number(date.slice(0, 4)) === now.getFullYear()) return date;
    // A stated year stays put when the clock moves; a date without one moves with it.
    const later = new Date(now.getFullYear() + 10, now.getMonth(), now.getDate());
    for (const sentence of sentencesOf(toLines(text))) {
      const start = dateParser.findDateRange(sentence, now).start;
      const found = start ? dateParser.formatIsoDate(start) : "";
      if (!found || found === date || found.slice(5) !== date.slice(5)) continue;
      const again = dateParser.findDateRange(sentence, later).start;
      if (again && dateParser.formatIsoDate(again) === found) return found;
    }
    return date;
  }

  /**
   * Builds one event draft from captured text. Anything the text doesn't
   * mention is left blank for the user to fill in, and guesses are listed
   * in `checks` so the card can ask the user to confirm them.
   *
   * @param {string} rawText
   * @param {Date} [now] injectable clock, for tests
   * @param {string} [context] the whole capture, when this is one part of it (for the year, see withStatedYear)
   * @returns {EventDraft}
   */
  function parseEvent(rawText, now = new Date(), context = rawText) {
    const original = normalize(rawText);
    // "7.30pm" is read as "7:30pm" everywhere (title, times); the notes keep the text as written.
    const text = dateParser.withColonTimes(original);
    const lines = toLines(text);
    /** @type {EventCheck[]} */
    const checks = [];

    let repeat = recurrence.findRecurrence(text, now);
    // Read the date from lines about the event itself, skipping "RSVP by Oct 14" and the like,
    // and from text without the repeat's end ("every Tuesday until Dec 1" starts on a Tuesday).
    const eventLines =
      sentencesOf(lines)
        .filter((sentence) => !isSideLine(sentence))
        .join("\n") || text;
    const whenText = repeat ? recurrence.withoutRepeatEnd(eventLines) : eventLines;

    let date = "";
    let endDate = "";
    let startTime = "";
    let endTime = "";
    let durationAssumed = false;

    const dateTimeSpan = dateParser.findDateTimeSpan(whenText, now);
    if (dateTimeSpan) {
      // "Oct 17 9:00 AM – Oct 18 5:00 PM": one event across both days.
      date = dateParser.formatIsoDate(dateTimeSpan.start);
      endDate = dateParser.formatIsoDate(dateTimeSpan.end);
      startTime = dateTimeSpan.startTime;
      endTime = dateTimeSpan.endTime;
    } else {
      // If the event's own lines have no date, look at the whole text, still without the repeat's
      // end ("Club meets MWF 4pm until Dec 10" starts on a Mon/Wed/Fri, not on Dec 10).
      const wholeWhenText = repeat ? recurrence.withoutRepeatEnd(text) : text;
      let range = dateParser.findDateRange(whenText, now);
      // The time comes from the same lines as the date: a flyer whose only date is a deadline
      // ("Applications due 09.17.26 @ 11:59PM") is about that deadline, time and all.
      let timeText = whenText;
      if (!range.start && whenText !== wholeWhenText) {
        range = dateParser.findDateRange(wholeWhenText, now);
        if (range.start && !dateParser.findTimeRange(whenText).start) timeText = wholeWhenText;
      }
      date = range.start ? dateParser.formatIsoDate(range.start) : "";
      endDate = range.end ? dateParser.formatIsoDate(range.end) : "";

      const time = dateParser.findTimeRange(timeText);
      startTime = time.start ?? "";
      durationAssumed = Boolean(time.start && !time.end);
      endTime = time.end ?? (time.start ? dateParser.addMinutes(time.start, DEFAULT_DURATION_MINUTES) : "");
      if (time.guessed && startTime) {
        const times = time.end ? `${clockLabel(startTime)}–${clockLabel(endTime)}` : clockLabel(startTime);
        checks.push({
          field: "startTime",
          message: `“${time.guessed}” didn't say AM or PM, so it's set to ${times}. Check the time.`,
        });
      }

      // "Flu shot clinic Oct 19-20, 9am-4pm" happens each day, not nonstop for two days.
      if (!repeat && date && endDate && startTime && dateParser.daysBetween(date, endDate) <= MAX_DAILY_SPAN_DAYS) {
        repeat = { freq: "DAILY", interval: 1, byDay: [], until: endDate };
        endDate = "";
      }
    }

    const stated = repeat ? date : withStatedYear(date, String(context), now);
    if (stated !== date) {
      if (endDate) endDate = dateParser.addDays(endDate, dateParser.daysBetween(date, stated));
      date = stated;
    }

    if (repeat) {
      // "Every Tuesday and Thursday" names the days, not a start: begin on whichever comes first,
      // unless the text also gives a real date ("starting Oct 20").
      if (!dateTimeSpan && date && !dateParser.findDateRange(whenText.replace(ANY_WEEKDAY, " "), now).start) date = "";
      // With a repeat, a span like "Oct 16 – Dec 4" is when it repeats, not one long event.
      if (endDate && !repeat.until && !dateTimeSpan) repeat = { ...repeat, until: endDate };
      if (!dateTimeSpan) endDate = "";
      date = recurrence.firstOccurrenceOnOrAfter(repeat, date || todayIso(now));
      repeat = recurrence.finishRule(repeat, date);
    }

    endDate ||= date;
    // "10pm–2am" (or a default hour that runs past midnight) ends the next day.
    if (startTime && date && endDate === date && endTime <= startTime) endDate = dateParser.addDays(date, 1);

    const nextWeekday = whenText.match(NEXT_WEEKDAY);
    if (nextWeekday && date) {
      checks.push({
        field: "date",
        message: `“${nextWeekday[0]}” is set to ${dayLabel(date)}, the week after this one. Check the date.`,
      });
    }

    const location = eventText.findLocation(lines);
    return {
      title: eventText.findTitle(lines, location, isSideLine),
      date,
      startTime,
      endDate,
      endTime,
      allDay: !startTime,
      timeZone: timeZones.findTimeZone(whenText),
      location,
      details: original,
      repeat,
      checks,
      ...(durationAssumed ? { durationAssumed: true } : {}),
    };
  }

  /** @param {string} line */
  const hasEventDate = (line, now) => !isSideLine(line) && dateParser.findDateRange(line, now).start !== null;

  /**
   * A title from a flyer's headline (its biggest words, src/lib/ocr-headline.js), or "" when the
   * headline is a date, small print, or too short to name anything.
   * @param {string} headline
   * @param {Date} [now]
   */
  function titleFromHeadline(headline, now = new Date()) {
    const title = eventText.tidyTitle(headline);
    const letters = title.replace(/[^\p{L}]/gu, "").length;
    return letters >= 4 && looksLikeTitle(title, now) ? title : "";
  }

  /** @param {string} line */
  function looksLikeTitle(line, now) {
    return (
      !hasEventDate(line, now) &&
      !eventText.isOnlyDateOrTime(line) &&
      !eventText.BOILERPLATE_LINE.test(line) &&
      !/^\s*(?:when|date|time|location|where|venue|address|room)\s*:/i.test(line) &&
      !/^(?:@|📍)/u.test(line) &&
      !eventText.MEETING_LINK.test(line) &&
      eventText.findLocation([line]) !== line.trim()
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
      const draft = parseEvent(block.join("\n"), now, text);
      const previous = merged[merged.length - 1];
      // The same date and time again is a detail of the event before it, not a new event.
      if (
        previous &&
        previous.draft.date === draft.date &&
        (!draft.startTime || draft.startTime === previous.draft.startTime)
      ) {
        previous.lines.push(...block);
        previous.draft = parseEvent(previous.lines.join("\n"), now, text);
      } else {
        merged.push({ lines: [...block], draft });
      }
    }

    const events = merged.map((entry) => entry.draft).filter((draft) => draft.date);
    return events.length >= 2 ? events.slice(0, MAX_EVENTS) : [parseEvent(text, now)];
  }

  // Events and plans that the category keywords don't cover.
  const EVENT_WORD =
    /\b(?:appointments?|appt|events?|dentist|doctor|dr\.?|checkup|check-up|therapy|haircut|vet|flight|trip|travel|wedding|reunion|ceremony|graduation|conference|workshop|rehearsal|practice|game|match|tournament|show|performance|recital|service|reservation|session|club|volunteer|tour|orientation|celebration|shower|funeral|visit|call|errand|chores?|pickup|pick-up|drop-off|move-in|move-out|tryouts?|auditions?|camp|retreat|vacation|holiday|due|reminder|laundry|groceries|grocery|shopping|cleaning)\b/i;
  // A line that starts with something to do: "Buy milk", "Call mom", "Pick up dry cleaning".
  const TASK_START =
    /^(?:please\s+)?(?:buy|get|grab|pick\s+up|drop\s+off|call|text|email|e-mail|message|meet|see|visit|book|schedule|reschedule|pay|renew|return|submit|send|finish|start|do|clean|cook|make|bake|wash|walk|feed|water|pack|unpack|move|fix|order|register|sign\s+up|apply|study|review|read|write|practice|prep|prepare|attend|go|bring|take|check|cancel|confirm|plan|celebrate|watch|remember|remind)\b/i;

  /**
   * Whether a draft could be an event or a plan. Any one sign is enough: a date, a time, a repeat,
   * a place, an event word ("dentist", "meeting"), or a to-do ("Buy milk"). Text with none of these
   * ("Hello, the grass is green") doesn't resemble an event at all.
   * @param {EventDraft} draft
   * @returns {boolean}
   */
  function looksLikeEvent(draft) {
    if (draft.date || draft.startTime || draft.repeat || draft.location) return true;
    // Links don't count: a kept "Source: https://…/events" line would otherwise pass any text.
    const text = `${draft.title ?? ""}\n${draft.details ?? ""}`.replace(/\b(?:source:\s*)?https?:\/\/\S+/gi, " ");
    // Loaded here, not at the top: pages load categories.js after this file.
    const categories = load("categories", "./categories.js");
    return (
      EVENT_WORD.test(text) ||
      Boolean(categories?.hasCategoryKeyword(text)) ||
      toLines(text).some((line) => TASK_START.test(line))
    );
  }

  /**
   * Removes a date/time at the start or end of a title:
   * "Fall Mixer — Fri, Oct 16 · 7pm" → "Fall Mixer", "Oct 16: Hack Night" → "Hack Night".
   * @param {string} title
   * @returns {string}
   */
  function stripDateFromTitle(title) {
    return eventText.titleFromLine(title) || title;
  }

  const api = {
    parseEvent,
    parseEvents,
    looksLikeEvent,
    titleFromHeadline,
    stripDateFromTitle,
    isSideLine,
    DEFAULT_DURATION_MINUTES,
    MAX_EVENTS,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventParser = api;
})(globalThis);
