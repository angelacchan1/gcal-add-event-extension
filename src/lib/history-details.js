/**
 * What History shows beyond its records' dates and categories: each added event's title, and whether it was
 * only opened in a Calendar tab (the extension can't see whether it was saved there) or saved by one-click add.
 *
 * Kept in this Chrome profile only, keyed by the record's ID, and never sent anywhere: the dashboard server
 * holds dates, categories, and capture methods, never titles. Details of records that no longer exist (cleared
 * or deleted) are dropped when History next loads (`keepOnly`).
 *
 * Tested in tests/history-details.test.js.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "historyDetails";
  // Matches the dashboard server's limit (MAX_ACCOUNT_EVENTS): older records are gone there anyway.
  const MAX_ENTRIES = 5000;
  const MAX_TITLE_LENGTH = 500;

  /**
   * @typedef {{ title: string, opened: boolean }} HistoryDetail
   *   opened: true when the event was only opened in a Calendar tab, so it may not have been saved
   */

  /** @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea */
  function createHistoryDetails(storageArea) {
    /** @returns {Promise<Record<string, HistoryDetail>>} */
    async function all() {
      const stored = (await storageArea.get(STORAGE_KEY))[STORAGE_KEY];
      return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
    }

    const store = {
      all,
      /**
       * @param {string} id the record's ID
       * @param {{ title?: unknown, opened?: boolean }} detail
       */
      async remember(id, { title, opened = false }) {
        if (typeof id !== "string" || !id) return;
        const entries = Object.entries(await all()).filter(([key]) => key !== id);
        entries.push([id, { title: typeof title === "string" ? title.slice(0, MAX_TITLE_LENGTH) : "", opened }]);
        await storageArea.set({ [STORAGE_KEY]: Object.fromEntries(entries.slice(-MAX_ENTRIES)) });
      },
      /**
       * Marks an event that was only opened in a Calendar tab as saved, once it's found in Google Calendar.
       * @param {string} id
       */
      async confirm(id) {
        const details = await all();
        if (!details[id]?.opened) return;
        details[id] = { ...details[id], opened: false };
        await storageArea.set({ [STORAGE_KEY]: details });
      },
      /** @param {string} id */
      async forget(id) {
        const details = await all();
        if (!(id in details)) return;
        delete details[id];
        await storageArea.set({ [STORAGE_KEY]: details });
      },
      /**
       * Drops the details of records that no longer exist.
       * @param {string[]} ids every record History has now
       */
      async keepOnly(ids) {
        const wanted = new Set(ids);
        const details = await all();
        const kept = Object.fromEntries(Object.entries(details).filter(([id]) => wanted.has(id)));
        if (Object.keys(kept).length !== Object.keys(details).length) await storageArea.set({ [STORAGE_KEY]: kept });
        return kept;
      },
    };
    // Chrome storage has no read/modify/write transaction: serialize changes from overlapping adds.
    let writes = Promise.resolve();
    for (const name of /** @type {const} */ (["remember", "confirm", "forget", "keepOnly"])) {
      const write = store[name];
      store[name] = /** @type {any} */ (
        (...args) => {
          const next = writes.then(() => /** @type {any} */ (write)(...args));
          writes = next.catch(() => {});
          return next;
        }
      );
    }
    return store;
  }

  const api = { STORAGE_KEY, MAX_ENTRIES, createHistoryDetails };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).historyDetails = api;
})(globalThis);
