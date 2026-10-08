/**
 * Google Calendar access for one-click add: asks Chrome for a Google access
 * token with the Calendar scopes (separate from dashboard sign-in, so either
 * works without the other). Chrome keeps and refreshes the token; when Google
 * rejects one, it's dropped and a fresh one is fetched once.
 *
 * `identity` is chrome.identity in the background, and a fake in tests.
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./google-calendar.js")} */
  const googleCalendar =
    typeof require === "function" ? require("./google-calendar.js") : global.SnapCal.googleCalendar;
  const { CalendarError, SCOPES } = googleCalendar;
  // Without these two, one-click add can't work (the others only show who's connected).
  const REQUIRED_SCOPES = SCOPES.filter((scope) => scope.includes("/auth/calendar"));

  /**
   * @param {{
   *   getAuthToken(details: object): Promise<string | { token?: string, grantedScopes?: string[] }>,
   *   removeCachedAuthToken(details: { token: string }): Promise<void>,
   * }} identity
   */
  function createCalendarAuth(identity) {
    /**
     * @param {boolean} interactive true shows Google's consent window (only after a click)
     * @returns {Promise<string>}
     */
    async function token(interactive) {
      let result;
      try {
        result = await identity.getAuthToken({ interactive, scopes: [...SCOPES], enableGranularPermissions: true });
      } catch (error) {
        const message = String(/** @type {any} */ (error)?.message ?? "");
        if (!interactive) throw new CalendarError("Connect Google Calendar in Settings to add with one click.", "auth");
        if (/not supported|unsupported|not available/i.test(message)) {
          throw new CalendarError(
            "One-click add needs Google Chrome. In this browser, events open in a Calendar tab instead.",
            "setup"
          );
        }
        if (/did not approve|cancel|closed/i.test(message)) {
          throw new CalendarError(
            "Calendar access wasn't allowed, so events will open in a Calendar tab instead.",
            "auth"
          );
        }
        throw new CalendarError(`Couldn't connect Google Calendar: ${message || "unknown error"}.`, "setup");
      }
      const value = typeof result === "string" ? result : result?.token;
      if (!value) throw new CalendarError("Connect Google Calendar in Settings to add with one click.", "auth");
      const granted = typeof result === "object" ? result.grantedScopes : undefined;
      if (Array.isArray(granted) && !REQUIRED_SCOPES.every((scope) => granted.includes(scope))) {
        await identity.removeCachedAuthToken({ token: value }).catch(() => {});
        throw new CalendarError(
          "One-click add needs permission to see and add calendar events. Connect again and tick both boxes.",
          "scope"
        );
      }
      return value;
    }

    /**
     * Runs a Calendar request with a token, retrying once with a fresh token if Google refused the first.
     * @template T
     * @param {(token: string) => Promise<T>} run
     * @param {{ interactive?: boolean }} [options]
     * @returns {Promise<T>}
     */
    async function withToken(run, { interactive = false } = {}) {
      const first = await token(interactive);
      try {
        return await run(first);
      } catch (error) {
        if (!(error instanceof CalendarError) || error.code !== "auth") throw error;
        await identity.removeCachedAuthToken({ token: first }).catch(() => {});
        return run(await token(interactive));
      }
    }

    /** Whether access was already granted (never shows a window). */
    async function isConnected() {
      try {
        await token(false);
        return true;
      } catch {
        return false;
      }
    }

    /** Forgets the token in this browser. (Google's own account page can remove the access entirely.) */
    async function disconnect() {
      try {
        await identity.removeCachedAuthToken({ token: await token(false) });
      } catch {
        // Nothing was connected.
      }
    }

    return { token, withToken, isConnected, disconnect };
  }

  const api = { createCalendarAuth, REQUIRED_SCOPES };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarAuth = api;
})(globalThis);
