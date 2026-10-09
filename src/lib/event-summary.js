/**
 * Plain-English summary of an event for the card, e.g.
 *   when:   "Fri, Oct 16, 7:00 – 9:00 PM EDT"
 *   local:  "Fri, Oct 16, 4:00 – 6:00 PM your time"   (only when the event is in another zone)
 *   relative: "in 12 days"
 *   repeat: "Weekly on Tue, Thu until Thu, Dec 10"
 * Pure logic on top of Intl, so it follows the user's language settings.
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

  const RELATIVE_DAYS_LIMIT = 60;
  /** @type {Intl.DateTimeFormatOptions} */
  const DAY_FORMAT = { weekday: "short", month: "short", day: "numeric" };
  /** @type {Intl.DateTimeFormatOptions} */
  const DAY_TIME_FORMAT = { ...DAY_FORMAT, hour: "numeric", minute: "2-digit" };

  /**
   * A Date showing the given wall-clock reading in the runtime's own zone.
   * @param {string} isoDate
   * @param {string} [time] HH:MM
   */
  function wallClockDate(isoDate, time = "00:00") {
    const [year, month, day] = isoDate.split("-").map(Number);
    const [hours, minutes] = time.split(":").map(Number);
    return new Date(year, month - 1, day, hours, minutes);
  }

  /**
   * "Fri, Oct 16, 7:00 – 9:00 PM" or "Fri, Oct 16 – Sun, Oct 18".
   * @param {Intl.DateTimeFormat} format
   * @param {Date} start
   * @param {Date|null} end
   */
  function formatSpan(format, start, end) {
    return end && end > start ? format.formatRange(start, end) : format.format(start);
  }

  /**
   * @param {Partial<EventDraft>} event
   * @param {{ now?: Date, locale?: string, userTimeZone?: string, clock?: string }} [options]
   * @returns {{ when: string, local: string, relative: string, isPast: boolean, repeat: string }}
   */
  function summarizeEvent(
    event,
    { now = new Date(), locale = undefined, userTimeZone = timeZones.browserTimeZone(), clock = "auto" } = {}
  ) {
    const empty = { when: "", local: "", relative: "", isPast: false, repeat: "" };
    if (!event?.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) return empty;

    const endDate = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
    const timed = !event.allDay && /^\d{2}:\d{2}$/.test(event.startTime ?? "");
    const hasEnd = timed && /^\d{2}:\d{2}$/.test(event.endTime ?? "");
    let when;
    let local = "";

    if (timed) {
      const timeFormat = { ...DAY_TIME_FORMAT, ...(clock === "auto" ? {} : { hour12: clock === "12" }) };
      const format = new Intl.DateTimeFormat(locale, timeFormat);
      const start = wallClockDate(event.date, event.startTime);
      when = formatSpan(format, start, hasEnd ? wallClockDate(endDate, event.endTime) : null);

      const zone = event.timeZone && timeZones.isValidTimeZone(event.timeZone) ? event.timeZone : "";
      if (zone && zone !== userTimeZone) {
        const startInstant = timeZones.zonedTimeToUtc(event.date, event.startTime, zone);
        when += ` ${timeZones.shortZoneName(zone, startInstant)}`;
        const localFormat = new Intl.DateTimeFormat(locale, { ...timeFormat, timeZone: userTimeZone });
        const endInstant = hasEnd ? timeZones.zonedTimeToUtc(endDate, event.endTime, zone) : null;
        local = `${formatSpan(localFormat, startInstant, endInstant)} your time`;
      }
    } else {
      const format = new Intl.DateTimeFormat(locale, DAY_FORMAT);
      when = formatSpan(format, wallClockDate(event.date), endDate > event.date ? wallClockDate(endDate) : null);
    }

    const today = dateParser.formatIsoDate(now);
    const days = dateParser.daysBetween(today, event.date);
    const repeatsLater = Boolean(event.repeat) && (!event.repeat.until || event.repeat.until >= today);
    const isPast = endDate < today && !repeatsLater;
    const relativeFormat = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const relative = Math.abs(days) <= RELATIVE_DAYS_LIMIT ? relativeFormat.format(days, "day") : "";

    let repeat = "";
    if (event.repeat) {
      repeat = recurrence.describeRecurrence(event.repeat, event.date);
      if (event.repeat.until)
        repeat += ` until ${new Intl.DateTimeFormat(locale, DAY_FORMAT).format(wallClockDate(event.repeat.until))}`;
    }
    return { when, local, relative, isPast, repeat };
  }

  const api = { summarizeEvent };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventSummary = api;
})(globalThis);
