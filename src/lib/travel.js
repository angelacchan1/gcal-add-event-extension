/**
 * Travel time: an optional "leave early" block before an event at a street
 * address (off campus), so the calendar shows when to head out.
 * Pure logic, shared by the card and the background.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./date-parser.js")} */
  const dateParser = typeof require === "function" ? require("./date-parser.js") : global.SnapCal.dateParser;

  const STREET_WORDS =
    "st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|pl|place|ct|court|pkwy|parkway|hwy|highway|sq|square|ter|terrace|cir|circle|plaza|pike|row";
  // "130 College Ave", "45 W 4th St.", "1600 Amphitheatre Parkway"
  const STREET_ADDRESS = new RegExp(`\\b\\d{1,6}[a-z]?\\s+(?:[\\w.'-]+\\s+){0,4}(?:${STREET_WORDS})\\b\\.?`, "i");
  // "Ithaca, NY 14850", "Brooklyn, NY", a US ZIP code
  const CITY_STATE = /,\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?\b/;
  const ZIP_CODE = /\b\d{5}(?:-\d{4})?\b(?!\s*(?:am|pm))/i;
  // Online places never need travel time.
  const ONLINE = /\b(?:zoom|google meet|meet\.google|teams|webex|online|virtual|livestream|discord)\b/i;

  /**
   * Whether a place looks like a street address or a town, rather than a room on campus.
   * @param {string} location
   */
  function looksOffCampus(location) {
    const text = String(location ?? "").trim();
    if (!text || ONLINE.test(text)) return false;
    return STREET_ADDRESS.test(text) || CITY_STATE.test(text) || ZIP_CODE.test(text);
  }

  /** "Ithaca Bakery, 400 N Meadow St, Ithaca, NY" → "Ithaca Bakery" */
  function placeName(location) {
    const first = String(location ?? "")
      .split(/[,\n]/)[0]
      .trim();
    return first.length > 60 ? `${first.slice(0, 57)}…` : first;
  }

  /**
   * The block before an event: from `minutes` before it starts until it starts, at the same place,
   * repeating with it. Null when it can't have one: no date or start time, or a repeating
   * event whose block would fall on the day before (that would repeat on the wrong days).
   *
   * @param {Partial<EventDraft>} event
   * @param {number} minutes
   * @returns {EventDraft | null}
   */
  function travelEvent(event, minutes) {
    if (!event?.date || !event.startTime || event.allDay || !(minutes > 0)) return null;
    // Imported series can include timezone-specific exclusions; do not create a misleading one-off block.
    if (event.recurrenceRules?.length) return null;
    const start = dateParser.shiftDateTime(event.date, event.startTime, -minutes);
    if (event.repeat && start.date !== event.date) return null;
    const place = placeName(event.location);
    return {
      title: place ? `Travel to ${place}` : "Travel time",
      date: start.date,
      startTime: start.time,
      endDate: event.date,
      endTime: event.startTime,
      allDay: false,
      timeZone: event.timeZone ?? "",
      location: event.location ?? "",
      details: `Leave for “${event.title || "your event"}”.`,
      repeat: event.repeat ?? null,
      category: event.category,
    };
  }

  const api = { looksOffCampus, placeName, travelEvent };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).travel = api;
})(globalThis);
