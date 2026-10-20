/**
 * Persists analytics records. The storage area is injected, so the background
 * uses chrome.storage.local while tests use an in-memory fake.
 *
 * Every record is cleaned on the way in and out (see analytics.sanitizeRecord),
 * so nothing beyond the allowed fields is ever kept, including records saved
 * by older versions, which `removeOldFields` rewrites once.
 *
 * Swapping this for a remote store (a server the admin owns) later only means
 * writing another object with the same methods.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./analytics.js")} */
  const analytics = typeof require === "function" ? require("./analytics.js") : global.SnapCal.analytics;

  const STORAGE_KEY = "analyticsRecords";
  // Keeps storage bounded; the oldest records are dropped first.
  const MAX_RECORDS = 5000;

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createAnalyticsStore(storageArea) {
    /** @returns {Promise<unknown[]>} */
    async function readRaw() {
      const stored = await storageArea.get(STORAGE_KEY);
      return Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
    }

    /** @returns {Promise<EventRecord[]>} */
    async function getRecords() {
      return (await readRaw()).map(analytics.sanitizeRecord).filter(Boolean);
    }

    /** @param {EventRecord[]} records */
    async function saveRecords(records) {
      const clean = records.map(analytics.sanitizeRecord).filter(Boolean);
      await storageArea.set({ [STORAGE_KEY]: clean.slice(-MAX_RECORDS) });
    }

    const store = {
      getRecords,
      /** @param {EventRecord} record */
      async addRecord(record) {
        await saveRecords([...(await getRecords()), record]);
      },
      /** @param {EventRecord[]} records */
      async addRecords(records) {
        const existing = await getRecords();
        const existingIds = new Set(existing.map((record) => record.id));
        await saveRecords([...existing, ...records.filter((record) => !existingIds.has(record.id))]);
      },
      /** @param {(record: EventRecord) => boolean} shouldRemove */
      async removeWhere(shouldRemove) {
        await saveRecords((await getRecords()).filter((record) => !shouldRemove(record)));
      },
      async clear() {
        await storageArea.set({ [STORAGE_KEY]: [] });
      },
      /**
       * Rewrites stored records without fields older versions kept (titles,
       * sites, times). Safe to run any number of times.
       * @returns {Promise<boolean>} whether anything had to be removed
       */
      async removeOldFields() {
        const raw = await readRaw();
        const clean = raw.map(analytics.sanitizeRecord).filter(Boolean);
        const changed = JSON.stringify(raw) !== JSON.stringify(clean);
        if (changed) await storageArea.set({ [STORAGE_KEY]: clean.slice(-MAX_RECORDS) });
        return changed;
      },
    };
    // Chrome storage has no read/modify/write transaction: serialize mutations from overlapping captures.
    let writes = Promise.resolve();
    for (const name of ["addRecord", "addRecords", "removeWhere", "clear", "removeOldFields"]) {
      const write = store[name];
      store[name] = (...args) => {
        const next = writes.then(() => write(...args));
        writes = next.catch(() => {});
        return next;
      };
    }
    return store;
  }

  const api = { createAnalyticsStore, STORAGE_KEY, MAX_RECORDS };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).analyticsStore = api;
})(globalThis);
