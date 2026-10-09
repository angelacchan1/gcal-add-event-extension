/** Explicit parsing choices; never changes a date when the user selected automatic detection. */
(function (global) {
  "use strict";
  const KEY = "localePreferences";
  const dateParser = typeof require === "function" ? require("./date-parser.js") : global.SnapCal.dateParser;
  const defaults = () => ({
    dateOrder: "auto",
    clock: "auto",
    duration: 60,
    timeZone: "",
    retainSource: false,
    saveDrafts: true,
    ocrLanguage: "eng",
  });
  function sanitize(raw = {}) {
    const value = /** @type {Record<string, any>} */ (raw && typeof raw === "object" ? raw : {});
    let timeZone = "";
    try {
      if (value.timeZone) {
        new Intl.DateTimeFormat("en", { timeZone: value.timeZone });
        timeZone = value.timeZone;
      }
    } catch {
      /* Fall back to the device's zone. */
    }
    return {
      dateOrder: ["auto", "day-first", "month-first"].includes(value.dateOrder) ? value.dateOrder : "auto",
      clock: ["auto", "12", "24"].includes(value.clock) ? value.clock : "auto",
      duration: [15, 30, 45, 60, 90, 120].includes(value.duration) ? value.duration : 60,
      timeZone,
      retainSource: value.retainSource === true,
      saveDrafts: value.saveDrafts !== false,
      ocrLanguage: ["eng", "spa", "fra", "deu"].includes(value.ocrLanguage) ? value.ocrLanguage : "eng",
    };
  }
  function normalizeDates(text, order) {
    if (order === "auto") return text;
    return text.replace(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g, (whole, first, second, year) => {
      const month = order === "day-first" ? second : first;
      const day = order === "day-first" ? first : second;
      const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const date = new Date(`${iso}T12:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : whole;
    });
  }
  function apply(events, preferences, originalText = "") {
    const prefs = sanitize(preferences);
    return events.map((event) => {
      const next = { ...event, timeZone: event.timeZone || prefs.timeZone };
      // The parser flags an assumed duration. Explicit ranges are never shortened.
      if (
        !event.allDay &&
        event.startTime &&
        !dateParser.findTimeRange(event.details || originalText).end &&
        !dateParser.findDateTimeSpan(event.details || originalText, new Date())
      ) {
        const date = new Date(`${event.date}T${event.startTime}:00Z`);
        if (!Number.isNaN(date.getTime())) {
          date.setUTCMinutes(date.getUTCMinutes() + prefs.duration);
          next.endDate = date.toISOString().slice(0, 10);
          next.endTime = date.toISOString().slice(11, 16);
        }
      }
      if (originalText) next.details = originalText;
      return next;
    });
  }
  const api = { KEY, defaults, sanitize, normalizeDates, apply };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).localePreferences = api;
})(globalThis);
