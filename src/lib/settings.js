/**
 * User preferences shared by the event card and the dashboard (for now, the
 * light/dark theme). The storage area is injected so tests can use a fake.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "settings";
  const THEMES = Object.freeze(["system", "light", "dark"]);
  const DEFAULTS = Object.freeze({ theme: "system" });

  /**
   * @typedef {{ theme: "system"|"light"|"dark" }} Settings
   */

  /**
   * Fills in defaults and drops anything unexpected from stored data.
   * @param {unknown} raw
   * @returns {Settings}
   */
  function sanitize(raw) {
    const theme = /** @type {any} */ (raw)?.theme;
    return { theme: THEMES.includes(theme) ? theme : DEFAULTS.theme };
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
    async function update(changes) {
      if ("theme" in changes && !THEMES.includes(changes.theme)) throw new Error(`Unknown theme: ${changes.theme}`);
      const next = sanitize({ ...(await get()), ...changes });
      await storageArea.set({ [STORAGE_KEY]: next });
      return next;
    }

    return { get, update };
  }

  const api = { createSettingsStore, sanitize, THEMES, DEFAULTS, STORAGE_KEY };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).settings = api;
})(globalThis);
