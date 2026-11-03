/**
 * User preferences: the light/dark theme (shared by the event card, popup,
 * and dashboard) and whether to share the anonymous usage count.
 * The storage area is injected so tests can use a fake.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "settings";
  const THEMES = Object.freeze(["system", "light", "dark"]);
  // Sharing the anonymous usage count is on unless the user turns it off (see usage-reporter.js).
  const DEFAULTS = Object.freeze({ theme: "system", shareUsage: true });

  /**
   * @typedef {{ theme: "system"|"light"|"dark", shareUsage: boolean }} Settings
   */

  /**
   * Fills in defaults and drops anything unexpected from stored data.
   * @param {unknown} raw
   * @returns {Settings}
   */
  function sanitize(raw) {
    const { theme, shareUsage } = /** @type {any} */ (raw) ?? {};
    return {
      theme: THEMES.includes(theme) ? theme : DEFAULTS.theme,
      shareUsage: typeof shareUsage === "boolean" ? shareUsage : DEFAULTS.shareUsage,
    };
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createSettingsStore(storageArea) {
    /** @returns {Promise<Settings>} */
    async function get() {
      const stored = await storageArea.get(STORAGE_KEY);
      return sanitize(stored[STORAGE_KEY]);
    }

    /**
     * @param {Partial<Settings>} changes
     * @returns {Promise<Settings>} the saved settings
     */
    async function writeChanges(changes) {
      if ("theme" in changes && !THEMES.includes(changes.theme)) throw new Error(`Unknown theme: ${changes.theme}`);
      if ("shareUsage" in changes && typeof changes.shareUsage !== "boolean") {
        throw new Error("shareUsage must be true or false.");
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

  const api = { createSettingsStore, sanitize, THEMES, DEFAULTS, STORAGE_KEY };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).settings = api;
})(globalThis);
