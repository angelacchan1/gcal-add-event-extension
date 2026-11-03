/**
 * How events reach Google Calendar, chosen on the settings page:
 *  - afterCapture, what happens after capturing an event on a web page (right-click, the keyboard
 *    shortcut, or Pick on this page): "card" (the default) shows the card to check it first; "open" skips
 *    the card and opens a filled-in Google Calendar tab; "save" skips the card and saves it straight to
 *    the calendar, with Undo (needs Google Calendar connected).
 *  - addMode follows the connection (set when Calendar is connected or disconnected, never chosen):
 *    "direct" when connected, so the card's Add saves straight away; "tab" otherwise, so it opens a tab.
 * Plus the chosen calendar and color, reminder presets, the conflict check, and the travel-time block for
 * events at an address. The storage area is injected so tests use a fake.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./reminders.js")} */
  const reminders = typeof require === "function" ? require("./reminders.js") : global.SnapCal.reminders;

  const STORAGE_KEY = "calendarPreferences";
  const ADD_MODES = Object.freeze(["tab", "direct"]);
  const AFTER_CAPTURE = Object.freeze(["card", "open", "save"]);
  // Google Calendar's event colors are "1" to "11"; "" keeps the calendar's own color.
  const COLOR_IDS = Object.freeze(["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]);
  const TRAVEL_MINUTES = Object.freeze([5, 10, 15, 20, 30, 45, 60, 90]);
  const MAX_CALENDAR_ID_LENGTH = 300;

  /**
   * @typedef {{
   *   addMode: "tab"|"direct",
   *   afterCapture: "card"|"open"|"save",
   *   calendarId: string,
   *   colorId: string,
   *   checkConflicts: boolean,
   *   liveDuplicates: boolean,
   *   travel: { autoOn: boolean, minutes: number },
   *   reminders: Record<string, number[] | null>,
   * }} CalendarPreferences
   */

  /** @returns {CalendarPreferences} */
  const defaults = () => ({
    addMode: "tab",
    afterCapture: "card",
    calendarId: "primary",
    colorId: "",
    checkConflicts: true,
    liveDuplicates: false,
    travel: { autoOn: false, minutes: 15 },
    reminders: reminders.sanitizePresets(null),
  });

  /**
   * Fills in defaults and drops anything unexpected.
   * @param {unknown} raw
   * @returns {CalendarPreferences}
   */
  function sanitize(raw) {
    const value = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : {};
    const base = defaults();
    const calendarId =
      typeof value.calendarId === "string" &&
      value.calendarId.trim() &&
      value.calendarId.length <= MAX_CALENDAR_ID_LENGTH
        ? value.calendarId.trim()
        : base.calendarId;
    const travel = value.travel && typeof value.travel === "object" ? value.travel : {};
    return {
      addMode: ADD_MODES.includes(value.addMode) ? value.addMode : base.addMode,
      afterCapture: AFTER_CAPTURE.includes(value.afterCapture) ? value.afterCapture : base.afterCapture,
      calendarId,
      colorId: COLOR_IDS.includes(value.colorId) ? value.colorId : base.colorId,
      checkConflicts: typeof value.checkConflicts === "boolean" ? value.checkConflicts : base.checkConflicts,
      liveDuplicates: value.liveDuplicates === true,
      travel: {
        autoOn: typeof travel.autoOn === "boolean" ? travel.autoOn : base.travel.autoOn,
        minutes: TRAVEL_MINUTES.includes(travel.minutes) ? travel.minutes : base.travel.minutes,
      },
      reminders: reminders.sanitizePresets(value.reminders),
    };
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createPreferencesStore(storageArea) {
    /** @returns {Promise<CalendarPreferences>} */
    async function get() {
      const stored = await storageArea.get(STORAGE_KEY);
      return sanitize(stored[STORAGE_KEY]);
    }

    /**
     * Saves changes, refusing values the settings page never offers.
     * @param {Partial<CalendarPreferences>} changes
     * @returns {Promise<CalendarPreferences>}
     */
    async function writeChanges(changes) {
      if ("addMode" in changes && !ADD_MODES.includes(changes.addMode))
        throw new Error("Unknown way of adding events.");
      if ("afterCapture" in changes && !AFTER_CAPTURE.includes(changes.afterCapture))
        throw new Error("Unknown choice for after a capture.");
      if ("colorId" in changes && !COLOR_IDS.includes(changes.colorId)) throw new Error("Unknown event color.");
      if ("travel" in changes && !TRAVEL_MINUTES.includes(changes.travel?.minutes)) {
        throw new Error("Pick a travel time from the list.");
      }
      const next = sanitize({ ...(await get()), ...changes });
      await storageArea.set({ [STORAGE_KEY]: next });
      return next;
    }

    let writes = Promise.resolve();
    function update(changes) {
      const snapshot = structuredClone(changes);
      const run = () => writeChanges(snapshot);
      const next = writes.then(() =>
        global.navigator?.locks ? global.navigator.locks.request(`gcal-settings:${STORAGE_KEY}`, run) : run()
      );
      writes = next.then(
        () => {},
        () => {}
      );
      return next;
    }
    return { get, update };
  }

  const api = {
    STORAGE_KEY,
    ADD_MODES,
    AFTER_CAPTURE,
    COLOR_IDS,
    TRAVEL_MINUTES,
    defaults,
    sanitize,
    createPreferencesStore,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarPreferences = api;
})(globalThis);
