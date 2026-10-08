/**
 * Syllabus mode: finds every exam, quiz, deadline, and day off in a course
 * syllabus (text, a screenshot read with OCR, or a PDF's text), for review on
 * a timeline before adding them all at once.
 *
 * Each line with a written date (month and day, or 10/14) is one item. Lines
 * about exams, quizzes, and due work are picked by default; other dated lines
 * (lecture topics) are listed but left unpicked. Pure logic, tested offline.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./date-parser.js")} */
  const dateParser = typeof require === "function" ? require("./date-parser.js") : global.SnapCal.dateParser;

  /** Checked in order; the first match names the item's kind. */
  const KINDS = Object.freeze([
    {
      kind: "no-class",
      label: "No class",
      pattern:
        /\b(?:no class(?:es)?|class(?:es)? cancell?ed|holiday|recess|reading (?:day|period)|(?:fall|spring|winter|thanksgiving|october|february|mid-?term) break)\b/i,
    },
    { kind: "exam", label: "Exam", pattern: /\b(?:exams?|midterms?|finals?|prelims?|tests?)\b/i },
    { kind: "quiz", label: "Quiz", pattern: /\bquiz(?:zes)?\b/i },
    {
      kind: "due",
      label: "Due",
      pattern:
        /\b(?:due|deadline|submit|submission|turn in|hand in|homework|hw ?\d+|psets?|problem sets?|assignments?|projects?|papers?|essays?|(?:lab )?reports?|presentations?|proposals?|drafts?|reflections?)\b/i,
    },
  ]);
  const DEFAULT_KIND = { kind: "class", label: "Class" };
  // Dates a person wrote out: "Oct 14", "14 October", "10/14", "14.10.2026", "2026-10-14". Weekday names alone are
  // too vague in a syllabus ("Tuesdays: lab"), so they don't count.
  const WRITTEN_DATE = new RegExp(
    [
      `\\b${dateParser.MONTH_PATTERN}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`,
      `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${dateParser.MONTH_PATTERN}`,
      "\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b",
      "\\b\\d{1,2}\\.\\d{1,2}\\.\\d{2,4}\\b",
      "\\b\\d{4}-\\d{2}-\\d{2}\\b",
    ].join("|"),
    "i"
  );
  const WRITTEN_YEAR = /\b(?:19|20)\d{2}\b/;
  // Dates more than this far ahead were rolled into next year by the date parser; a syllabus
  // covers one term, so they belong to earlier this term.
  const ROLLED_FORWARD_DAYS = 240;
  const DEADLINE_LEAD_MINUTES = 30;
  const MAX_ITEMS = 150;

  // Pieces removed when turning a syllabus row into a title.
  const NOISE = [
    new RegExp(`\\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|rsday|urday)?\\.?,?(?=\\s|$)`, "gi"),
    new RegExp(
      `\\b${dateParser.MONTH_PATTERN}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s*[-–—]\\s*(?:${dateParser.MONTH_PATTERN}\\.?\\s+)?\\d{1,2}(?:st|nd|rd|th)?)?(?:,?\\s*(?:19|20)\\d{2})?`,
      "gi"
    ),
    new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${dateParser.MONTH_PATTERN}(?:,?\\s*(?:19|20)\\d{2})?`, "gi"),
    /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
    /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g,
    /\b\d{4}-\d{2}-\d{2}\b/g,
    /\b(?:at|by|before|from)?\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\s*[-–—]\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)/gi,
    /\b(?:at|by|before)?\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)(?![a-z])/gi,
    /\b(?:at|by|before)?\s*\d{1,2}:\d{2}\b/gi,
    /\b(?:noon|midnight)\b/gi,
    /^\s*(?:week|wk)\.?\s*\d+\b/i,
    /^\s*(?:[-*•▪◦]|\d+[.)])\s+/,
  ];

  /** @param {string} line */
  function kindOf(line) {
    return KINDS.find((entry) => entry.pattern.test(line)) ?? DEFAULT_KIND;
  }

  /**
   * "Week 5 | Tue, Oct 14 | Midterm 1, 7:30–9pm" → "Midterm 1"
   * @param {string} line
   * @param {{ kind: string, label: string }} kind
   */
  function titleOf(line, kind) {
    let text = dateParser.withColonTimes(line); // "due 11.59pm" → "due 11:59pm", then removed with the other times
    for (const pattern of NOISE) text = text.replace(pattern, " ");
    text = text
      .replace(/[|·•]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s:,.–—-]+|[\s:,.–—-]+$/g, "")
      .replace(/\s+[:,–—-]\s+/g, " – ")
      .trim();
    if (!text) text = kind.label;
    if (kind.kind === "due" && !/\b(?:due|deadline)\b/i.test(text)) text = `${text} due`;
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /**
   * @param {Date} date
   * @param {string} line
   * @param {Date} now
   */
  function correctYear(date, line, now) {
    if (WRITTEN_YEAR.test(line)) return date;
    const daysAhead = (date.getTime() - now.getTime()) / 86_400_000;
    return daysAhead > ROLLED_FORWARD_DAYS ? new Date(date.getFullYear() - 1, date.getMonth(), date.getDate()) : date;
  }

  /**
   * @typedef {{
   *   id: string, title: string, kind: string, kindLabel: string, line: string,
   *   date: string, endDate: string, startTime: string, endTime: string, allDay: boolean,
   *   selected: boolean, past: boolean,
   * }} SyllabusItem
   */

  /**
   * One item from part of a row. `dateText` is where its date is written: the part itself,
   * or the row's first dated part ("Sep 8 | Recursion; HW 1 due Sep 10" → two items).
   * @param {string} part
   * @param {string} dateText
   * @param {string} line the whole row, kept as the event's notes
   * @param {Date} now
   * @param {string} today YYYY-MM-DD
   * @returns {Omit<SyllabusItem, "id"> | null}
   */
  function itemFrom(part, dateText, line, now, today) {
    const range = dateParser.findDateRange(dateText, now);
    if (!range.start) return null;
    const kind = kindOf(part);
    const start = correctYear(range.start, dateText, now);
    const shift = start.getTime() === range.start.getTime() ? 0 : -1;
    const end = range.end ? new Date(range.end.getFullYear() + shift, range.end.getMonth(), range.end.getDate()) : null;
    const date = dateParser.formatIsoDate(start);
    const endDate = end ? dateParser.formatIsoDate(end) : date;

    let { start: startTime, end: endTime } = dateParser.findTimeRange(part);
    startTime ??= "";
    endTime ??= "";
    if (startTime && !endTime) {
      if (kind.kind === "due") {
        // "Due 11:59pm": the event ends when it's due, so the calendar shows the last half hour.
        endTime = startTime;
        // Just after midnight, start at midnight rather than on the day before.
        startTime = endTime < "00:30" ? "00:00" : dateParser.addMinutes(endTime, -DEADLINE_LEAD_MINUTES);
      } else {
        endTime = dateParser.addMinutes(startTime, 60);
      }
    }
    const allDay = !startTime || kind.kind === "no-class";
    return {
      title: titleOf(part, kind),
      kind: kind.kind,
      kindLabel: kind.label,
      line,
      date,
      endDate,
      startTime: allDay ? "" : startTime,
      endTime: allDay ? "" : endTime,
      allDay,
      past: endDate < today,
      selected: kind.kind !== "class" && endDate >= today,
    };
  }

  /**
   * Every dated row in a syllabus, oldest first.
   * @param {string} text
   * @param {Date} [now]
   * @returns {SyllabusItem[]}
   */
  function findItems(text, now = new Date()) {
    const today = dateParser.formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
    const seen = new Set();
    /** @type {SyllabusItem[]} */
    const items = [];
    for (const rawLine of String(text ?? "").split(/\n+/)) {
      const line = rawLine.replace(/\s+/g, " ").trim();
      if (!line || !WRITTEN_DATE.test(line)) continue;
      const parts = line.split(/\s*;\s*/).filter(Boolean);
      const anchor = parts.find((part) => WRITTEN_DATE.test(part)) ?? line;
      for (const part of parts) {
        const item = itemFrom(part, WRITTEN_DATE.test(part) ? part : anchor, line, now, today);
        if (!item) continue;
        const key = `${item.title.toLowerCase()}|${item.date}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ id: `item-${items.length + 1}`, ...item });
      }
      if (items.length >= MAX_ITEMS) break;
    }
    return items
      .slice(0, MAX_ITEMS)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  }

  /**
   * An item as an event for the card, the API, or an .ics file.
   * @param {SyllabusItem} item
   * @param {string} [course] e.g. "CS 2110", put in front of the title
   * @returns {EventDraft}
   */
  function toDraft(item, course = "") {
    const prefix = course.trim() ? `${course.trim()} · ` : "";
    return {
      title: `${prefix}${item.title}`,
      date: item.date,
      startTime: item.startTime,
      endDate: item.endDate,
      endTime: item.endTime,
      allDay: item.allDay,
      timeZone: "",
      location: "",
      details: `From the syllabus: ${item.line}`,
      repeat: null,
      category: item.kind === "no-class" ? "other" : "academic",
    };
  }

  /**
   * A course code near the top of the syllabus ("CS 2110", "MATH 1920"), to label the events.
   * @param {string} text
   */
  function guessCourse(text) {
    const head = String(text ?? "")
      .split(/\n+/)
      .slice(0, 8)
      .join(" ");
    return head.match(/\b[A-Z]{2,5}\s?-?\d{3,4}[A-Z]?\b/)?.[0] ?? "";
  }

  const api = { KINDS, findItems, toDraft, guessCourse, titleOf, kindOf };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).syllabus = api;
})(globalThis);
