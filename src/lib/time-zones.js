/**
 * Time zones: spotting them in event text ("7pm ET") and converting
 * wall-clock times between zones. Pure logic built on Intl, no dependencies.
 */
(function (global) {
  "use strict";

  /** Abbreviations and names people write after a time, mapped to an IANA zone. */
  const ZONE_BY_ABBREVIATION = Object.freeze({
    et: "America/New_York",
    est: "America/New_York",
    edt: "America/New_York",
    eastern: "America/New_York",
    ct: "America/Chicago",
    cst: "America/Chicago",
    cdt: "America/Chicago",
    central: "America/Chicago",
    mt: "America/Denver",
    mst: "America/Denver",
    mdt: "America/Denver",
    mountain: "America/Denver",
    pt: "America/Los_Angeles",
    pst: "America/Los_Angeles",
    pdt: "America/Los_Angeles",
    pacific: "America/Los_Angeles",
    akst: "America/Anchorage",
    akdt: "America/Anchorage",
    hst: "Pacific/Honolulu",
    utc: "UTC",
    gmt: "UTC",
    bst: "Europe/London",
    cet: "Europe/Paris",
    cest: "Europe/Paris",
    eet: "Europe/Athens",
    eest: "Europe/Athens",
    ist: "Asia/Kolkata",
    sgt: "Asia/Singapore",
    jst: "Asia/Tokyo",
    kst: "Asia/Seoul",
    aest: "Australia/Sydney",
    aedt: "Australia/Sydney",
    nzst: "Pacific/Auckland",
    nzdt: "Pacific/Auckland",
  });

  const ABBREVIATION_PATTERN = Object.keys(ZONE_BY_ABBREVIATION)
    .sort((a, b) => b.length - a.length)
    .join("|");

  // A zone only counts right after a time ("7pm ET", "19:00 (CET)"), so words
  // like "PT session" or "CT scan" elsewhere in the text are never misread.
  const ZONE_AFTER_TIME = new RegExp(
    `(?:\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|\\d{1,2}:\\d{2}|noon)\\s*\\(?\\s*(${ABBREVIATION_PATTERN})\\b`,
    "i"
  );
  const ZONE_BY_NAME = /\b(eastern|central|mountain|pacific)\s+(?:standard\s+|daylight\s+)?time\b/i;

  /**
   * Finds the time zone an event's times are written in.
   * @param {string} text
   * @returns {string} IANA zone, or "" when the text doesn't say
   */
  function findTimeZone(text) {
    const match = String(text ?? "").match(ZONE_AFTER_TIME) ?? String(text ?? "").match(ZONE_BY_NAME);
    return match ? ZONE_BY_ABBREVIATION[match[1].toLowerCase()] : "";
  }

  /** @returns {string} the browser's IANA zone */
  function browserTimeZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  /**
   * @param {string} zone
   * @returns {boolean}
   */
  function isValidTimeZone(zone) {
    if (typeof zone !== "string" || !zone) return false;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The wall-clock reading in a zone at an instant.
   * @param {number} instant ms since epoch
   * @param {string} zone
   * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number }}
   */
  function wallClock(instant, zone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(instant));
    const part = (type) => Number(parts.find((entry) => entry.type === type).value);
    return {
      year: part("year"),
      month: part("month"),
      day: part("day"),
      hour: part("hour"),
      minute: part("minute"),
      second: part("second"),
    };
  }

  /**
   * How far a zone's wall clock is ahead of UTC at a given instant.
   * @param {number} instant ms since epoch
   * @param {string} zone
   * @returns {number} offset in ms
   */
  function zoneOffsetMs(instant, zone) {
    const { year, month, day, hour, minute, second } = wallClock(instant, zone);
    return Date.UTC(year, month - 1, day, hour, minute, second) - instant;
  }

  /**
   * The date and time on the wall clock in a zone at an instant.
   * @param {Date|number} instant
   * @param {string} zone
   * @returns {{ date: string, time: string }} YYYY-MM-DD and HH:MM
   */
  function utcToZoned(instant, zone) {
    const { year, month, day, hour, minute } = wallClock(Number(instant), zone);
    const pad = (value) => String(value).padStart(2, "0");
    return { date: `${year}-${pad(month)}-${pad(day)}`, time: `${pad(hour)}:${pad(minute)}` };
  }

  /**
   * A zone's short name at an instant, e.g. "EDT", or "GMT+2" where there's no common name.
   * @param {string} zone
   * @param {Date} [at]
   */
  function shortZoneName(zone, at = new Date()) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(at);
    return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
  }

  /**
   * Converts a wall-clock time in a zone to the matching instant.
   * Re-checks the offset once so times next to a daylight-saving switch land correctly.
   *
   * @param {string} isoDate YYYY-MM-DD
   * @param {string} time HH:MM or HH:MM:SS
   * @param {string} zone IANA zone
   * @returns {Date}
   */
  function zonedTimeToUtc(isoDate, time, zone) {
    const [year, month, day] = isoDate.split("-").map(Number);
    const [hours, minutes, seconds = 0] = time.split(":").map(Number);
    const asUtc = Date.UTC(year, month - 1, day, hours, minutes, seconds);
    const firstGuess = asUtc - zoneOffsetMs(asUtc, zone);
    return new Date(asUtc - zoneOffsetMs(firstGuess, zone));
  }

  /**
   * A short label such as "GMT-4" for a zone right now.
   * @param {string} zone
   * @param {Date} [now]
   */
  function offsetLabel(zone, now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(now);
    return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
  }

  /**
   * A readable name such as "New York (GMT-4)".
   * @param {string} zone IANA zone
   * @param {Date} [now]
   */
  function zoneLabel(zone, now = new Date()) {
    const slash = zone.indexOf("/");
    const city = (slash === -1 ? zone : zone.slice(slash + 1)).replace(/_/g, " ").replace(/\//g, " – ");
    return `${city} (${offsetLabel(zone, now)})`;
  }

  /**
   * All zones grouped by region for a <select>, e.g. { America: [{ id, label }] }.
   * @param {Date} [now]
   * @returns {Array<{ region: string, zones: Array<{ id: string, label: string }> }>}
   */
  function groupedTimeZones(now = new Date()) {
    const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    const groups = new Map();
    for (const id of zones.includes("UTC") ? zones : ["UTC", ...zones]) {
      const slash = id.indexOf("/");
      const region = slash === -1 ? "Other" : id.slice(0, slash);
      if (!groups.has(region)) groups.set(region, []);
      groups.get(region).push({ id, label: zoneLabel(id, now) });
    }
    return [...groups.entries()].map(([region, list]) => ({ region, zones: list }));
  }

  const api = {
    findTimeZone,
    browserTimeZone,
    isValidTimeZone,
    zonedTimeToUtc,
    utcToZoned,
    shortZoneName,
    offsetLabel,
    zoneLabel,
    groupedTimeZones,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).timeZones = api;
})(globalThis);
