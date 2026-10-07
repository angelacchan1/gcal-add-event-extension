/**
 * Other dates and start times the captured text mentions, besides the ones the
 * parser picked. When there's more than one, the card marks the field as
 * unsure (a soft amber underline) and lets the user cycle through them.
 * Pure logic: reads the draft's captured text (its details).
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./date-parser.js")} */
  const dateParser = load("dateParser", "./date-parser.js");
  /** @type {typeof import("./event-parser.js")} */
  const eventParser = load("eventParser", "./event-parser.js");

  const MAX_CHOICES = 4;
  // Where one date or time ends and another begins inside a line.
  const SEGMENT_BREAK = /(?<=[.!?])\s+(?=[A-Z])|\s+[|·•;]\s+|\s+or\s+|\s+\/\s+/i;

  /** @param {string} text */
  function segmentsOf(text) {
    return String(text ?? "")
      .split(/\n+/)
      .flatMap((line) => line.split(SEGMENT_BREAK))
      .map((segment) => segment.trim())
      .filter((segment) => segment && !eventParser.isSideLine(segment));
  }

  /** The chosen value first, then the others in the order the text mentions them. */
  const choices = (chosen, found) => [...new Set([chosen, ...found].filter(Boolean))].slice(0, MAX_CHOICES);

  /**
   * @param {Partial<EventDraft>} draft
   * @param {Date} [now]
   * @returns {{ date: string[], startTime: string[] }} each list has 2+ entries, or is empty when there's no doubt
   */
  function alternativesFor(draft, now = new Date()) {
    const segments = segmentsOf(draft?.details ?? "");
    // A repeating event's dates come from its pattern ("every Tuesday until Dec 1"), so they're not alternatives.
    const dates = draft?.repeat
      ? []
      : choices(
          draft?.date,
          segments.map((segment) => {
            const start = dateParser.findDateRange(segment, now).start;
            return start ? dateParser.formatIsoDate(start) : "";
          })
        );
    const times = draft?.allDay
      ? []
      : choices(
          draft?.startTime,
          segments.map((segment) => dateParser.findTimeRange(segment).start ?? "")
        );
    return { date: dates.length > 1 ? dates : [], startTime: times.length > 1 ? times : [] };
  }

  /**
   * The next choice after the current value (wrapping around), for the card's cycle button.
   * @param {string[]} list
   * @param {string} current
   */
  function nextChoice(list, current) {
    if (list.length === 0) return current;
    const index = list.indexOf(current);
    return list[(index + 1) % list.length];
  }

  const api = { alternativesFor, nextChoice, segmentsOf };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).alternatives = api;
})(globalThis);
