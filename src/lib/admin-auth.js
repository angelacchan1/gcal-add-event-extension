/**
 * Admin passcode for the analytics dashboard.
 *
 * The passcode is never stored. Only a salted PBKDF2-SHA256 hash is kept, and
 * checks use a constant-time comparison. Users of the extension never need it:
 * it only guards the dashboard.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "adminPasscode";
  const ITERATIONS = 210_000; // OWASP 2023 guidance for PBKDF2-SHA256
  const MIN_PASSCODE_LENGTH = 6;

  const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const fromHex = (hex) => Uint8Array.from(hex.match(/.{2}/g) ?? [], (pair) => parseInt(pair, 16));

  /**
   * @param {string} passcode
   * @param {BufferSource} salt
   * @param {number} iterations
   * @returns {Promise<string>} hex hash
   */
  async function deriveHash(passcode, salt, iterations) {
    const { subtle } = globalThis.crypto;
    const key = await subtle.importKey("raw", new TextEncoder().encode(passcode), "PBKDF2", false, ["deriveBits"]);
    const bits = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
    return toHex(new Uint8Array(bits));
  }

  /** Compares without exiting early, so timing doesn't leak how much matched. */
  function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    let difference = 0;
    for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
    return difference === 0;
  }

  /**
   * @param {string} passcode
   * @returns {string|null} a problem to show the admin, or null if acceptable
   */
  function validatePasscode(passcode) {
    if (typeof passcode !== "string" || passcode.length < MIN_PASSCODE_LENGTH) {
      return `Use at least ${MIN_PASSCODE_LENGTH} characters.`;
    }
    return null;
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createAdminAuth(storageArea) {
    async function hasPasscode() {
      const stored = await storageArea.get(STORAGE_KEY);
      return Boolean(stored[STORAGE_KEY]?.hash);
    }

    /** @param {string} passcode */
    async function setPasscode(passcode) {
      const problem = validatePasscode(passcode);
      if (problem) throw new Error(problem);
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const hash = await deriveHash(passcode, salt, ITERATIONS);
      await storageArea.set({ [STORAGE_KEY]: { hash, salt: toHex(salt), iterations: ITERATIONS } });
    }

    /**
     * @param {string} passcode
     * @returns {Promise<boolean>}
     */
    async function verifyPasscode(passcode) {
      const stored = (await storageArea.get(STORAGE_KEY))[STORAGE_KEY];
      if (!stored?.hash || typeof passcode !== "string") return false;
      const hash = await deriveHash(passcode, fromHex(stored.salt), stored.iterations);
      return constantTimeEqual(hash, stored.hash);
    }

    /**
     * Replaces the passcode; the current one must be right.
     * @param {string} currentPasscode
     * @param {string} newPasscode
     */
    async function changePasscode(currentPasscode, newPasscode) {
      if (!(await verifyPasscode(currentPasscode))) throw new Error("Your current passcode isn't right.");
      await setPasscode(newPasscode);
    }

    /**
     * Forgets the passcode so a new one can be created. Callers must erase the
     * data it protects at the same time, or this would bypass the gate.
     */
    async function clearPasscode() {
      await storageArea.set({ [STORAGE_KEY]: null });
    }

    return { hasPasscode, setPasscode, verifyPasscode, changePasscode, clearPasscode };
  }

  const api = { createAdminAuth, validatePasscode, MIN_PASSCODE_LENGTH };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).adminAuth = api;
})(globalThis);
