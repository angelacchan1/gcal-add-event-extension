/**
 * The anonymous usage count: how many people have the extension and use it.
 *
 * Each install makes a random ID (crypto.randomUUID), which isn't linked to
 * the person, the browser, or anything they do. The background sends that ID,
 * the extension's version, the computer's kind (Mac, Windows, ChromeOS, Linux),
 * and which features were used that day (yes/no flags, like "used syllabus
 * mode"; never what was captured) to the usage server: once when the extension
 * is installed, once on each day it's used, and again that day only when a
 * feature is used for the first time that day. Turning off "Share anonymous
 * usage count" stops the pings and deletes the ID, so turning it back on starts
 * a new, unlinked one.
 *
 * Storage, settings, fetch, and the clock are injected so every rule is tested.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "usageReporter";
  /** Features counted for the admin's adoption chart and funnel, one bit each (the server ORs a day's bits). */
  const FEATURES = Object.freeze({
    highlight: 1,
    screenshot: 2,
    image: 4,
    text: 8,
    syllabus: 16,
    oneClick: 32,
    share: 64,
    added: 128,
  });
  const ALL_FEATURE_BITS = Object.values(FEATURES).reduce((all, bit) => all | bit, 0);
  /** The computer's kind, in five buckets (chrome.runtime.getPlatformInfo's os → what's sent). */
  const PLATFORMS = Object.freeze({ mac: "mac", win: "win", linux: "linux", cros: "cros" });

  /** @param {unknown} os */
  const platformBucket = (os) => (typeof os === "string" && os in PLATFORMS ? PLATFORMS[os] : os ? "other" : "");

  /**
   * Feature names → their bits; unknown names are ignored.
   * @param {Array<string|false|null|undefined>} names
   */
  const featureBits = (names) =>
    (names ?? []).reduce((bits, name) => bits | (typeof name === "string" ? (FEATURES[name] ?? 0) : 0), 0);
  const PING_PATH = "/v1/ping";
  const STATS_PATH = "/v1/stats";

  /** @param {Date} date → "YYYY-MM-DD" in UTC, matching the server's days */
  const utcDay = (date) => date.toISOString().slice(0, 10);

  /**
   * Turns a server address into its origin ("https://name.workers.dev"), or throws.
   * Only https is allowed, so the count can't be sent in the clear.
   * @param {string} address
   * @returns {string}
   */
  function normalizeServerUrl(address) {
    let url;
    try {
      url = new URL(String(address).trim());
    } catch {
      throw new Error(`"${address}" isn't a web address.`);
    }
    if (url.protocol !== "https:") throw new Error("The usage server address must start with https://");
    if (url.username || url.password)
      throw new Error("The usage server address can't contain a user name or password.");
    return url.origin;
  }

  /**
   * @param {Object} options
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void>, remove(key: string): Promise<void> }} options.storage
   * @param {{ get(): Promise<{ shareUsage: boolean }> }} options.settingsStore
   * @param {string} options.server usage server origin, or "" when the count is off
   * @param {string} options.version the extension's version
   * @param {typeof fetch} [options.fetchImpl]
   * @param {() => Date} [options.now]
   * @param {() => string} [options.newId]
   * @param {() => Promise<string>} [options.platform] the computer's kind (chrome.runtime.getPlatformInfo().os)
   */
  function createUsageReporter({
    storage,
    settingsStore,
    server,
    version,
    fetchImpl = (input, init) => fetch(input, init),
    now = () => new Date(),
    newId = () => crypto.randomUUID(),
    platform = async () => "",
  }) {
    const endpoint = server ? `${normalizeServerUrl(server)}${PING_PATH}` : "";

    let revision = 0;
    /** @type {Promise<any>} */
    let reports = Promise.resolve();
    let stateWrites = Promise.resolve();
    function changeState(write) {
      const next = stateWrites.then(write);
      stateWrites = next.catch(() => {});
      return next;
    }
    const writeState = (state, expectedRevision) =>
      changeState(() => {
        if (expectedRevision === revision) return storage.set({ [STORAGE_KEY]: state });
      });

    async function readState() {
      const stored = (await storage.get(STORAGE_KEY))[STORAGE_KEY];
      return stored && typeof stored === "object" ? stored : {};
    }

    /**
     * Sends today's ping if it hasn't gone yet, or if this use adds something new to today's.
     * @param {{ used: boolean, features?: Array<string|false|null|undefined> }} options
     *   used: true when the extension was actually used (not just installed); features: names from FEATURES
     * @returns {Promise<"off"|"opted-out"|"already-sent"|"sent">}
     */
    async function report({ used, features = [] }, expectedRevision) {
      if (!endpoint) return "off";
      if (!(await settingsStore.get()).shareUsage) return "opted-out";

      const state = await readState();
      if (expectedRevision !== revision) return "opted-out";
      const today = utcDay(now());
      const sentToday = state.lastDay === today;
      const sentFeatures = sentToday && Number.isInteger(state.lastFeatures) ? state.lastFeatures : 0;
      const todayFeatures = (sentFeatures | featureBits(features)) & ALL_FEATURE_BITS;
      // One ping a day, plus one when an install-only day turns into use, and one per feature first used that day.
      const nothingNew = (state.lastUsed || !used) && todayFeatures === sentFeatures;
      if (sentToday && nothingNew) return "already-sent";

      const installId = typeof state.installId === "string" ? state.installId : newId();
      // Keep the ID even if sending fails, so retries don't count the same person twice.
      if (installId !== state.installId) await writeState({ ...state, installId }, expectedRevision);
      const os = platformBucket(await platform().catch(() => ""));
      if (expectedRevision !== revision || !(await settingsStore.get()).shareUsage) return "opted-out";

      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: installId,
          version,
          used: used || (sentToday && Boolean(state.lastUsed)),
          features: todayFeatures,
          os,
        }),
        keepalive: true,
        credentials: "omit",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`The usage server answered ${response.status}.`);

      if (expectedRevision !== revision) return "opted-out";
      await writeState(
        {
          installId,
          lastDay: today,
          lastUsed: used || (sentToday && Boolean(state.lastUsed)),
          lastFeatures: todayFeatures,
        },
        expectedRevision
      );
      return "sent";
    }

    /** Forgets the install ID (when the user turns the count off). */
    async function forget() {
      revision++;
      await changeState(() => storage.remove(STORAGE_KEY));
    }

    return {
      report(options) {
        const expectedRevision = revision;
        const next = reports.then(() => report(options, expectedRevision));
        reports = next.catch(() => {});
        return next;
      },
      forget,
    };
  }

  /**
   * An error the dashboard answers with a "Sign in with Google" button.
   * @param {string} message
   */
  function signInError(message) {
    return Object.assign(new Error(message), { needsSignIn: true });
  }

  /**
   * The stats filters the server understands, cleaned (anything else is dropped).
   * @param {{ days?: number|string, users?: string, os?: string, version?: string }} [filters]
   */
  function statsQuery({ days, users, os, version } = {}) {
    const query = new URLSearchParams();
    if ([7, 30, 90].includes(Number(days))) query.set("days", String(Number(days)));
    if (["new", "returning"].includes(users)) query.set("users", users);
    if (["mac", "win", "linux", "cros", "other"].includes(os)) query.set("os", os);
    if (typeof version === "string" && /^\d{1,4}(?:\.\d{1,4}){0,3}$/.test(version)) query.set("version", version);
    const text = query.toString();
    return text ? `?${text}` : "";
  }

  /**
   * Admin dashboard: reads the totals and product analytics from the usage server.
   * @param {string} server usage server origin
   * @param {string} token the signed-in admin's Google access token
   * @param {{ filters?: { days?: number, users?: string, os?: string, version?: string }, fetchImpl?: typeof fetch }} [options]
   */
  async function fetchStats(server, token, { filters = {}, fetchImpl = (input, init) => fetch(input, init) } = {}) {
    if (!token) throw signInError("Sign in with Google to see users.");
    let response;
    try {
      response = await fetchImpl(`${normalizeServerUrl(server)}${STATS_PATH}${statsQuery(filters)}`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: "omit",
        cache: "no-store",
      });
    } catch {
      throw new Error("Couldn't reach the usage server. Check the address and your connection.");
    }
    if (response.status === 401) throw signInError("Your Google sign-in has expired. Sign in again to see users.");
    if (response.status === 403) throw new Error("This Google account doesn't have admin access.");
    if (!response.ok) throw new Error(`The usage server answered ${response.status}.`);
    const stats = await response.json();
    if (!stats || !Array.isArray(stats.byDay) || typeof stats.installs !== "number") {
      throw new Error("The usage server sent something unexpected.");
    }
    return stats;
  }

  const api = {
    createUsageReporter,
    fetchStats,
    statsQuery,
    normalizeServerUrl,
    utcDay,
    featureBits,
    platformBucket,
    FEATURES,
    STORAGE_KEY,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).usageReporter = api;
})(globalThis);
