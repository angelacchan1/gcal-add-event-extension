/**
 * The popup's "Recent" list: the last few events you added, kept in
 * chrome.storage.session, which lives in memory and is cleared when Chrome
 * closes. Nothing here is written to disk or sent anywhere.
 * The storage area is injected so tests use a fake.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "recentCaptures";
  const MAX_ITEMS = 5;
  const MAX_TEXT = 200;
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

  /**
   * @typedef {{ title: string, date: string, startTime: string, location: string, link: string, addedAt: number }} RecentCapture
   */

  /** Only Google Calendar links are kept (an event's page, or the filled-in create page). */
  const isCalendarLink = (value) => {
    try {
      const url = new URL(String(value));
      return url.protocol === "https:" && (url.hostname === "calendar.google.com" || url.hostname === "www.google.com");
    } catch {
      return false;
    }
  };

  /**
   * @param {unknown} raw
   * @returns {RecentCapture | null}
   */
  function sanitize(raw) {
    const value = raw && typeof raw === "object" ? /** @type {Record<string, any>} */ (raw) : null;
    if (!value || typeof value.title !== "string" || !ISO_DAY.test(value.date ?? "")) return null;
    return {
      title: value.title.trim().slice(0, MAX_TEXT) || "(No title)",
      date: value.date,
      startTime: CLOCK.test(value.startTime ?? "") ? value.startTime : "",
      location: typeof value.location === "string" ? value.location.trim().slice(0, MAX_TEXT) : "",
      link: isCalendarLink(value.link) ? String(value.link) : "",
      addedAt: Number.isFinite(value.addedAt) ? value.addedAt : 0,
    };
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createRecentCaptures(storageArea) {
    /** @returns {Promise<RecentCapture[]>} newest first */
    async function list() {
      const stored = (await storageArea.get(STORAGE_KEY))[STORAGE_KEY];
      return (Array.isArray(stored) ? stored : []).map(sanitize).filter(Boolean).slice(0, MAX_ITEMS);
    }

    /**
     * @param {Partial<EventDraft>} event
     * @param {{ link?: string, now?: number }} [options]
     */
    async function add(event, { link = "", now = Date.now() } = {}) {
      const entry = sanitize({ ...event, link, addedAt: now });
      if (!entry) return;
      await storageArea.set({ [STORAGE_KEY]: [entry, ...(await list())].slice(0, MAX_ITEMS) });
    }

    /**
     * Removes an event (after Undo).
     * @param {{ title?: string, date?: string }} event
     */
    async function forget(event) {
      const title = String(event?.title ?? "").trim() || "(No title)";
      const kept = (await list()).filter((item) => !(item.title === title && item.date === event?.date));
      await storageArea.set({ [STORAGE_KEY]: kept });
    }

    async function clear() {
      await storageArea.set({ [STORAGE_KEY]: [] });
    }

    let writes = Promise.resolve();
    const serialize =
      (write) =>
      (...args) => {
        const next = writes.then(() => write(...args));
        writes = next.catch(() => {});
        return next;
      };
    return { list, add: serialize(add), forget: serialize(forget), clear: serialize(clear) };
  }

  const api = { STORAGE_KEY, MAX_ITEMS, sanitize, createRecentCaptures };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).recentCaptures = api;
})(globalThis);
