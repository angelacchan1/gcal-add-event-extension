/**
 * Turns the text captured from a page into a draft calendar event.
 * Pure logic: no DOM, no Chrome APIs.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./date-parser.js")} */
  const dateParser = typeof require === "function" ? require("./date-parser.js") : global.SnapCal.dateParser;

  const DEFAULT_DURATION_MINUTES = 60;
  const MAX_TITLE_LENGTH = 120;

  const LOCATION_LABEL = /^\s*(?:location|where|venue|place|address|room)\s*[:\-–]\s*(.+)$/i;
  const STREET_ADDRESS =
    /\b\d{1,5}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|place|pl|court|ct)\b/i;
  const MEETING_LINK = /\S*(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com)\S*/i;
  const FIELD_LABEL = /^\s*(?:when|date|time|location|where|venue|address|room)\s*:/i;
  const TITLE_LABEL = /^\s*(?:event|title|what)\s*:\s*/i;

  /**
   * @typedef {Object} EventDraft
   * @property {string} title
   * @property {string} date      YYYY-MM-DD, or "" if none was found
   * @property {string} startTime HH:MM, or "" for all-day
   * @property {string} endTime   HH:MM, or "" for all-day
   * @property {boolean} allDay
   * @property {string} location
   * @property {string} details   the original captured text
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
      if (/^(?:@|📍)\s*\S/u.test(line)) return line.replace(/^(?:@|📍)\s*/u, "").trim();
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
   * Picks the first line that reads like a name for the event.
   * @param {string[]} lines
   * @param {string} location
   * @returns {string}
   */
  function findTitle(lines, location) {
    const candidate = lines.find((line) => !isOnlyDateOrTime(line) && !FIELD_LABEL.test(line) && line !== location);
    if (!candidate) return "";
    const title = candidate.replace(TITLE_LABEL, "");
    return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title;
  }

  /**
   * Builds an event draft from captured text. Anything the text doesn't
   * mention is left blank for the user to fill in.
   *
   * @param {string} rawText
   * @param {Date} [now] injectable clock, for tests
   * @returns {EventDraft}
   */
  function parseEvent(rawText, now = new Date()) {
    const text = String(rawText ?? "")
      .replace(/\u00a0/g, " ")
      .trim();
    const lines = toLines(text);

    const date = dateParser.findDate(text, now);
    const { start, end } = dateParser.findTimeRange(text);
    const location = findLocation(lines);

    return {
      title: findTitle(lines, location),
      date: date ? dateParser.formatIsoDate(date) : "",
      startTime: start ?? "",
      endTime: end ?? (start ? dateParser.addMinutes(start, DEFAULT_DURATION_MINUTES) : ""),
      allDay: !start,
      location,
      details: text,
    };
  }

  const api = { parseEvent, DEFAULT_DURATION_MINUTES };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventParser = api;
})(globalThis);
