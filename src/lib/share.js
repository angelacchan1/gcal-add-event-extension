/**
 * Sharing an event with friends: a Google Calendar "add this event" link and
 * a QR code for it. Anyone who opens the link gets the event pre-filled in
 * their own calendar. The link holds the title, time, place, and repeat, but
 * not the captured text (that can be private), so it also stays short enough
 * for a QR code. Everything is made on this computer.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./calendar-url.js")} */
  const calendarUrl = typeof require === "function" ? require("./calendar-url.js") : global.SnapCal.calendarUrl;
  // The vendored QR encoder (vendor/qr, MIT). A variable path keeps the type checker out of vendor code.
  const QR_LIBRARY = "../../vendor/qr/qrcode.js";
  /** @type {any} */
  const qrcode = typeof require === "function" ? require(QR_LIBRARY) : global.qrcode;

  // Version 40 at the "M" error-correction level holds 2,331 bytes; stay well under so codes scan easily.
  const MAX_QR_LENGTH = 1200;

  /**
   * The link friends open to add the event to their own Google Calendar.
   * @param {Partial<EventDraft>} event
   * @param {string} [defaultTimeZone]
   */
  function shareUrl(event, defaultTimeZone) {
    if (event.recurrenceRules?.length)
      throw new Error("Share this imported series as an .ics file to preserve repeats and exclusions.");
    return calendarUrl.buildCalendarUrl(sharedEvent(event), defaultTimeZone);
  }

  /** Keep private captured notes out of both shared links and shared files. */
  function sharedEvent(event) {
    return { ...event, details: event?.url && /^https:\/\//.test(event.url) ? event.url : "" };
  }

  /**
   * A QR code as one SVG path (each dark square is "M x y h1 v1 h-1 z"), in a size×size grid
   * that already includes the 4-square quiet zone scanners need.
   * @param {string} text
   * @returns {{ size: number, path: string }}
   */
  function qrPath(text) {
    if (!text) throw new Error("Nothing to put in the QR code.");
    if (text.length > MAX_QR_LENGTH) throw new Error("This event is too long for a QR code. Copy the link instead.");
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    const QUIET_ZONE = 4;
    const count = code.getModuleCount();
    const parts = [];
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (code.isDark(row, column)) parts.push(`M${column + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`);
      }
    }
    return { size: count + QUIET_ZONE * 2, path: parts.join("") };
  }

  /** "ccc-fall-mixer.svg" style file names. */
  function fileNameFor(title, extension) {
    const slug = String(title ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    return `${slug || "event"}-qr.${extension}`;
  }

  const api = { shareUrl, sharedEvent, qrPath, fileNameFor, MAX_QR_LENGTH };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).share = api;
})(globalThis);
