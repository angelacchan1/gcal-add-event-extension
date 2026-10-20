/**
 * Remembers which events were already added, so the card can warn
 * "You already added this event on Oct 4". Each entry is a fingerprint of
 * the title and date plus the day it was added; titles are never stored.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./fingerprints.js")} */
  const fingerprints = typeof require === "function" ? require("./fingerprints.js") : global.SnapCal.fingerprints;

  const STORAGE_KEY = "addedEventFingerprints";
  const MAX_ENTRIES = 2000;
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

  /**
   * @typedef {{ key: string, addedOn: string }} HistoryEntry
   */

  /**
   * @param {unknown} raw
   * @returns {HistoryEntry[]}
   */
  function sanitize(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (entry) =>
        entry &&
        typeof entry.key === "string" &&
        fingerprints.FINGERPRINT_PATTERN.test(entry.key) &&
        typeof entry.addedOn === "string" &&
        ISO_DAY.test(entry.addedOn)
    );
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   * @param {{ fingerprint(kind: string, ...parts: string[]): Promise<string> }} fingerprinter
   */
  function createEventHistory(storageArea, fingerprinter) {
    /** @param {{ title?: unknown, date?: unknown }} event */
    function keyFor(event) {
      const title = fingerprints.normalizeText(event?.title);
      const date = typeof event?.date === "string" && ISO_DAY.test(event.date) ? event.date : "";
      return title && date ? fingerprinter.fingerprint("event", title, date) : Promise.resolve(null);
    }

    async function entries() {
      return sanitize((await storageArea.get(STORAGE_KEY))[STORAGE_KEY]);
    }

    const store = {
      /**
       * @param {{ title?: unknown, date?: unknown }} event
       * @param {string} addedOn YYYY-MM-DD
       */
      async remember(event, addedOn) {
        const key = await keyFor(event);
        if (!key) return;
        const others = (await entries()).filter((entry) => entry.key !== key);
        await storageArea.set({ [STORAGE_KEY]: [...others, { key, addedOn }].slice(-MAX_ENTRIES) });
      },
      /**
       * @param {{ title?: unknown, date?: unknown }} event
       * @returns {Promise<{ addedOn: string } | null>}
       */
      async find(event) {
        const key = await keyFor(event);
        if (!key) return null;
        const match = (await entries()).find((entry) => entry.key === key);
        return match ? { addedOn: match.addedOn } : null;
      },
      /**
       * Forgets an event (after Undo), so the card won't say it was already added.
       * @param {{ title?: unknown, date?: unknown }} event
       */
      async forget(event) {
        const key = await keyFor(event);
        if (!key) return;
        await storageArea.set({ [STORAGE_KEY]: (await entries()).filter((entry) => entry.key !== key) });
      },
      async clear() {
        await storageArea.set({ [STORAGE_KEY]: [] });
      },
    };
    // Chrome storage has no read/modify/write transaction: serialize mutations from overlapping captures.
    let writes = Promise.resolve();
    for (const name of ["remember", "forget", "clear"]) {
      const write = store[name];
      store[name] = (...args) => {
        const next = writes.then(() => write(...args));
        writes = next.catch(() => {});
        return next;
      };
    }
    return store;
  }

  const api = { createEventHistory, STORAGE_KEY, MAX_ENTRIES };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventHistory = api;
})(globalThis);
