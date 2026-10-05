/**
 * One-way fingerprints: a way to recognize something seen before without
 * keeping it. Duplicate warnings and learned categories need to know "this
 * title came up before", but the title itself is never stored, only a salted
 * SHA-256 of it (shortened). The salt is random per browser, so the same
 * title gives different fingerprints in different browsers.
 *
 * Runs in the background service worker, which always has crypto.subtle.
 */
(function (global) {
  "use strict";

  const SALT_KEY = "fingerprintSalt";
  const FINGERPRINT_LENGTH = 32; // hex characters (128 bits)
  const FINGERPRINT_PATTERN = /^[0-9a-f]{32}$/;

  /** @param {Uint8Array} bytes */
  const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  /**
   * Lower-case letters and digits only, so "Fall Mixer!" and "fall  mixer" match.
   * @param {unknown} text
   */
  function normalizeText(text) {
    return String(text ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  /** @param {string} text */
  async function sha256Hex(text) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return toHex(new Uint8Array(digest));
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createFingerprinter(storageArea) {
    let saltPromise = null;

    function getSalt() {
      saltPromise ??= (async () => {
        const stored = (await storageArea.get(SALT_KEY))[SALT_KEY];
        if (typeof stored === "string" && FINGERPRINT_PATTERN.test(stored)) return stored;
        const fresh = toHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
        await storageArea.set({ [SALT_KEY]: fresh });
        return fresh;
      })().catch((error) => {
        saltPromise = null; // try again next time
        throw error;
      });
      return saltPromise;
    }

    /**
     * @param {string} kind what is being fingerprinted ("event", "word"), so different kinds never collide
     * @param {...string} parts
     * @returns {Promise<string>} 32 hex characters
     */
    async function fingerprint(kind, ...parts) {
      const salt = await getSalt();
      return (await sha256Hex([salt, kind, ...parts].join("\u0000"))).slice(0, FINGERPRINT_LENGTH);
    }

    return { fingerprint };
  }

  const api = { createFingerprinter, normalizeText, FINGERPRINT_PATTERN, SALT_KEY };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).fingerprints = api;
})(globalThis);
