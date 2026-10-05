/**
 * Persists analytics records. The storage area is injected, so the background
 * uses chrome.storage.local while tests use an in-memory fake.
 *
 * Swapping this for a remote store (a server the admin owns) later only means
 * writing another object with the same methods.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "analyticsRecords";
  // Keeps storage bounded; the oldest records are dropped first.
  const MAX_RECORDS = 5000;

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createAnalyticsStore(storageArea) {
    /** @returns {Promise<import("./analytics.js").EventRecord[]>} */
    async function getRecords() {
      const stored = await storageArea.get(STORAGE_KEY);
      return Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
    }

    /** @param {import("./analytics.js").EventRecord[]} records */
    async function saveRecords(records) {
      await storageArea.set({ [STORAGE_KEY]: records.slice(-MAX_RECORDS) });
    }

    return {
      getRecords,
      /** @param {import("./analytics.js").EventRecord} record */
      async addRecord(record) {
        await saveRecords([...(await getRecords()), record]);
      },
      /** @param {import("./analytics.js").EventRecord[]} records */
      async addRecords(records) {
        const existingIds = new Set((await getRecords()).map((record) => record.id));
        const fresh = records.filter((record) => !existingIds.has(record.id));
        await saveRecords([...(await getRecords()), ...fresh]);
      },
      /** @param {(record: import("./analytics.js").EventRecord) => boolean} shouldRemove */
      async removeWhere(shouldRemove) {
        await saveRecords((await getRecords()).filter((record) => !shouldRemove(record)));
      },
      async clear() {
        await saveRecords([]);
      },
    };
  }

  const api = { createAnalyticsStore, STORAGE_KEY, MAX_RECORDS };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).analyticsStore = api;
})(globalThis);
