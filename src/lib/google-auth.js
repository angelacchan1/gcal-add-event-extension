(function (global) {
  "use strict";
  const SESSION_KEY = "googleDashboardSession";
  const REMEMBER_KEY = "rememberedGoogleSession";
  const EVENTS_UPDATED_KEY = "accountEventsUpdated";
  let logoutRevision = 0;
  let signingIn = null;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[SESSION_KEY]) {
      extractionCache.clear();
      if (!changes[SESSION_KEY].newValue) logoutRevision++;
    }
  });
  function server() {
    const url = new URL(global.SnapCal.authConfig.SERVER);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
      throw new Error("Google sign-in is not configured.");
    return url.origin;
  }
  function configured() {
    try {
      server();
      return Boolean(
        chrome.runtime.getManifest().oauth2?.client_id &&
        !chrome.runtime.getManifest().oauth2.client_id.startsWith("CONFIGURE")
      );
    } catch {
      return false;
    }
  }
  async function request(path, token, init = {}) {
    const service = path === "/v1/auth/me" ? "login" : "worker";
    const report = (status) =>
      chrome.runtime?.sendMessage?.({ type: "LOCAL_HEALTH", service, status })?.catch(() => {});
    const response = await fetch(`${server()}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
      credentials: "omit",
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(path === "/v1/ai/plan" ? 135000 : 15000),
    }).catch((error) => {
      report(0);
      if (path === "/v1/ai/plan" && error?.name === "TimeoutError")
        throw new Error(
          "Extraction timed out. Your source is still here. Retry or select the event heading and its date range."
        );
      throw error;
    });
    if (!response.ok) {
      report(response.status);
      const body = await response.json().catch(() => ({}));
      const owner = response.status === 401 ? await session() : null;
      if (owner?.token === token) {
        await chrome.storage.local.remove(REMEMBER_KEY);
        await chrome.storage.session.remove(SESSION_KEY);
        if (!["web", "app"].includes(owner.authMethod)) await chrome.identity.removeCachedAuthToken({ token });
      }
      if (path === "/v1/ai/plan" && response.status === 404)
        throw new Error("AI assistance isn’t available yet. Calendar-file (.ics) import is still available.");
      // The status lets callers tell a limit (429) from other failures.
      throw Object.assign(new Error(body.error ?? `The server answered ${response.status}.`), {
        status: response.status,
      });
    }
    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch (error) {
      if (path === "/v1/ai/plan" && error?.name === "TimeoutError")
        throw new Error("Extraction timed out before the response finished. Your source is still here; retry.");
      throw error;
    }
  }
  /**
   * Chrome's sign-in errors in words a person can act on. Other Chromium browsers (Edge, Brave, Opera) don't have
   * Chrome's Google sign-in; adding events works there anyway.
   * @param {unknown} error
   */
  function signInProblem(error) {
    const message = String(/** @type {any} */ (error)?.message ?? "");
    if (/not supported|unsupported|not available/i.test(message))
      return "Google sign-in needs Google Chrome. Calendar-file (.ics) import remains available in this browser.";
    if (/browser sign-?in|turned off|signin is disabled/i.test(message))
      return "Turn on Chrome sign-in (Chrome Settings → You and Google) to sign in. Calendar-file (.ics) import works without sign-in.";
    if (/did not approve|cancel|closed/i.test(message)) return "Google sign-in was cancelled.";
    if (/bad client|invalid.client|oauth2.*client|invalid.*redirect|redirect_uri_mismatch/i.test(message))
      return "Google sign-in setup needs attention: the OAuth client must match this extension’s ID. See SETUP.md, step 2.";
    return message || "Google sign-in didn't work. Please try again.";
  }
  async function connect(options = {}) {
    const revision = logoutRevision;
    if (!configured()) throw new Error("Google sign-in is not configured yet. Contact the extension owner.");
    const publicRequest = async (path, init = {}) => {
      const response = await fetch(`${server()}${path}`, {
        ...init,
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 404)
        throw new Error("Deploy the updated Google sign-in server first. See SETUP.md, step 5.");
      if (!response.ok)
        throw new Error(body.error || "Google account selection needs server setup. See SETUP.md, step 5.");
      return body;
    };
    const config = await publicRequest("/v1/auth/config");
    if (typeof config.clientId !== "string" || !config.clientId.endsWith(".apps.googleusercontent.com"))
      throw new Error("Google account selection is not configured.");
    const random = () =>
      Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, "0")).join("");
    const state = random();
    const verifier = random();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const redirectUri = chrome.identity.getRedirectURL("google");
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      prompt: "select_account",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    if (revision !== logoutRevision) throw new Error("Sign-in was cancelled by sign-out. Please try again.");
    let returned;
    try {
      returned = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true });
    } catch (error) {
      throw new Error(signInProblem(error));
    }
    if (!returned) throw new Error("Google sign-in was cancelled.");
    const callback = new URL(returned);
    const expected = new URL(redirectUri);
    if (
      callback.origin !== expected.origin ||
      callback.pathname !== expected.pathname ||
      callback.searchParams.get("state") !== state
    )
      throw new Error("Google sign-in could not be verified. Please try again.");
    if (callback.searchParams.has("error")) throw new Error("Google sign-in was cancelled or denied.");
    const code = callback.searchParams.get("code");
    if (!code) throw new Error("Google did not return a sign-in code.");
    if (revision !== logoutRevision) throw new Error("Sign-in was cancelled by sign-out. Please try again.");
    const completed = await publicRequest("/v1/auth/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        verifier,
        redirectUri,
        intent: options.intent || "signin",
        remember: options.remember === true,
      }),
    });
    const { token, user, expiresAt } = completed;
    if (
      typeof token !== "string" ||
      !token ||
      !user ||
      typeof user.isNewAccount !== "boolean" ||
      !Number.isFinite(expiresAt)
    )
      throw new Error("Google returned an incomplete sign-in response.");
    await request("/v1/auth/me", token);
    if (revision !== logoutRevision) throw new Error("Sign-in was cancelled by sign-out. Please try again.");
    const value = { token, user, authMethod: "app", expiresAt };
    await chrome.storage.session.set({ [SESSION_KEY]: value });
    if (options.remember === true) await chrome.storage.local.set({ [REMEMBER_KEY]: value });
    else await chrome.storage.local.remove(REMEMBER_KEY);
    if (revision !== logoutRevision) {
      if (/** @type {any} */ ((await chrome.storage.local.get(REMEMBER_KEY))[REMEMBER_KEY])?.token === token)
        await chrome.storage.local.remove(REMEMBER_KEY);
      if (/** @type {any} */ ((await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY])?.token === token)
        await chrome.storage.session.remove(SESSION_KEY);
      await request("/v1/auth/logout", token, { method: "POST" }).catch(() => {});
      throw new Error("Sign-in was cancelled by sign-out. Please try again.");
    }
    return user;
  }
  function signIn(options = {}) {
    // Multiple controls in the same page share one consent window and one session write.
    return (signingIn ??= (async () => {
      if (typeof options.remember !== "boolean" && global.SnapCal.appNav?.loginOptions)
        options = await global.SnapCal.appNav.loginOptions(options.intent || "signin");
      return connect(options);
    })().finally(() => {
      signingIn = null;
    }));
  }
  /** @returns {Promise<{token: string, user: {id: string, email: string, name: string, role: string}, authMethod?: string, expiresAt?: number} | null>} */
  async function session() {
    const revision = logoutRevision;
    /** @type {any} */
    let value = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY];
    if (!value) {
      value = (await chrome.storage.local.get(REMEMBER_KEY))[REMEMBER_KEY];
      if (revision !== logoutRevision) return null;
      if (value?.authMethod === "app" && value.expiresAt > Date.now())
        await chrome.storage.session.set({ [SESSION_KEY]: value });
      else value = null;
    }
    if (value?.expiresAt && value.expiresAt <= Date.now()) {
      await chrome.storage.session.remove(SESSION_KEY);
      await chrome.storage.local.remove(REMEMBER_KEY);
      return null;
    }
    return value ?? null;
  }
  async function activeSession() {
    const revision = logoutRevision;
    const current = await session();
    if (!current?.token) return null;
    // Web-selected accounts must never be replaced by Chrome’s primary profile account.
    if (["web", "app"].includes(current.authMethod)) return current;
    let result;
    try {
      // Let Chrome refresh expired tokens without opening another consent window.
      result = await chrome.identity.getAuthToken({ interactive: false });
    } catch {
      // A temporary Chrome identity failure must not discard a still-valid server session.
      return revision === logoutRevision && (await session())?.token === current.token ? current : null;
    }
    const token = typeof result === "string" ? result : result?.token;
    const latest = await session();
    if (revision !== logoutRevision || !latest) return null;
    if (latest.token !== current.token)
      return latest.token === token && latest.user.id === current.user.id ? latest : null;
    if (!token || token === current.token) return current;
    const user = await request("/v1/auth/me", token);
    const verified = await session();
    if (revision !== logoutRevision || !verified) return null;
    if (verified.token !== current.token)
      return verified.token === token && verified.user.id === current.user.id ? verified : null;
    // A changed Chrome account must never redirect a pending save into somebody else's account.
    if (user.id !== current.user.id) throw new Error("Your Google account changed. Sign out, then sign in again.");
    const refreshed = { token, user };
    await chrome.storage.session.set({ [SESSION_KEY]: refreshed });
    return refreshed;
  }
  async function verify() {
    const revision = logoutRevision;
    if (!configured()) return null;
    const current = await activeSession();
    if (!current?.token) return null;
    const user = await request("/v1/auth/me", current.token);
    // Verification must never recreate a session removed in another tab.
    if (revision !== logoutRevision || (await session())?.token !== current.token) return null;
    return user;
  }
  async function signOut() {
    logoutRevision++;
    extractionCache.clear();
    const current = await session();
    await chrome.storage.local.remove(REMEMBER_KEY);
    await chrome.storage.session.remove(SESSION_KEY);
    if (current?.authMethod === "app") {
      await request("/v1/auth/logout", current.token, { method: "POST" });
    }
    if (current?.token && !["web", "app"].includes(current.authMethod))
      await chrome.identity.removeCachedAuthToken({ token: current.token });
  }
  // Memory only: never persist source text or AI results on disk.
  const extractionCache = new Map();
  function extractionSections(source) {
    // Collapse only consecutive identical lines. Global deduplication can erase
    // a second event's title, date, or shared venue.
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const cleaned = [];
    for (const line of lines) {
      if (line.trim() && cleaned.length && line.trim() === cleaned.at(-1).trim()) continue;
      cleaned.push(line);
    }
    const text = cleaned.join("\n").trim();
    if (text.length <= 30000) return [text];
    const sections = [];
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + 30000, text.length);
      if (end < text.length) {
        // Prefer a paragraph boundary; retain overlap to carry nearby headings.
        const paragraph = text.lastIndexOf("\n\n", end);
        const line = text.lastIndexOf("\n", end);
        const boundary = paragraph > start + 27000 ? paragraph : line;
        if (boundary > start + 27000) end = boundary;
      }
      sections.push(text.slice(start, end));
      if (end === text.length) break;
      start = Math.max(start + 1, end - 1500);
    }
    return sections;
  }
  async function extractionRequest(current, init) {
    const { onProgress, ...requestInit } = init;
    const body = JSON.parse(String(init.body));
    if (body.mode !== "extract") return request("/v1/ai/plan", current.token, requestInit);
    if (typeof body.text !== "string" || body.text.length > 100000)
      throw new Error("Use at most 100,000 text characters.");
    const revision = logoutRevision;
    const checkOwner = async () => {
      requestInit.signal?.throwIfAborted();
      const owner = await session();
      if (revision !== logoutRevision || owner?.token !== current.token || owner?.user.id !== current.user.id)
        throw new Error("Your account changed during extraction. Try again.");
    };
    await checkOwner();
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify([current.user.id, current.token, body]))
    );
    const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    await checkOwner();
    for (const [entry, cached] of extractionCache) if (cached.until < Date.now()) extractionCache.delete(entry);
    const cached = extractionCache.get(key);
    if (cached) {
      await checkOwner();
      const result = JSON.parse(cached.json);
      onProgress?.({ completed: 1, total: 1, events: result.events, cached: true });
      return result;
    }
    const sections = body.media ? [body.text] : extractionSections(body.text);
    const plans = new Array(sections.length);
    const abort = new AbortController();
    const signal = requestInit.signal ? AbortSignal.any([requestInit.signal, abort.signal]) : abort.signal;
    let next = 0,
      completed = 0;
    const merge = () => {
      const events = new Map();
      const questions = new Set();
      for (const plan of plans.filter(Boolean)) {
        for (const question of plan.questions) questions.add(question);
        for (const event of plan.events) {
          // Include all fields: differing facts must remain visible for review.
          const identity = JSON.stringify([
            event.title,
            event.date,
            event.startTime,
            event.endTime,
            event.endDate,
            event.allDay,
            event.location,
            event.timeZone,
          ]);
          const previous = events.get(identity);
          if (!previous) events.set(identity, { ...event });
          else if (event.details && !(previous.details || "").includes(event.details)) {
            previous.details = event.details.includes(previous.details || "")
              ? event.details
              : `${previous.details}\n\n${event.details}`;
          }
        }
      }
      return {
        summary: "Review the extracted event details before saving.",
        questions: [...questions],
        events: [...events.values()],
      };
    };
    onProgress?.({ completed: 0, total: sections.length, events: [] });
    const run = async () => {
      while (next < sections.length) {
        const index = next++;
        await checkOwner();
        const plan = await request("/v1/ai/plan", current.token, {
          ...requestInit,
          signal: AbortSignal.any([signal, AbortSignal.timeout(135000)]),
          body: JSON.stringify({ ...body, text: sections[index] }),
        });
        await checkOwner();
        if (!plan || !Array.isArray(plan.events))
          throw new Error(
            "The server did not return an event list. Reload the extension and retry; if this continues, check that it uses the current backend."
          );
        if (plan.events.length > 150)
          throw new Error("This source contains more than 150 events. Split it into smaller event groups.");
        // Older response formats can omit empty question metadata. Preserve
        // every returned event while rejecting malformed, non-array metadata.
        if (plan.questions === undefined) plan.questions = [];
        if (!Array.isArray(plan.questions))
          throw new Error("The server returned invalid clarification details. Your source is still here; retry.");
        signal.throwIfAborted();
        plans[index] = plan;
        completed++;
        const partial = merge();
        onProgress?.({ completed, total: sections.length, events: partial.events });
      }
    };
    try {
      // Four sections cover 100k characters, using at most two requests at once.
      await Promise.all(Array.from({ length: Math.min(2, sections.length) }, run));
    } catch (error) {
      abort.abort();
      throw error;
    }
    const merged = merge();
    const result = sections.length === 1 ? { ...plans[0], events: merged.events } : merged;
    if (result.events.length > 150)
      throw new Error(
        "This source contains more than 150 events. Split it into smaller event groups to review every event."
      );
    await checkOwner();
    if (!result.questions.length && result.events.length) {
      if (extractionCache.size >= 3) extractionCache.delete(extractionCache.keys().next().value);
      extractionCache.set(key, { until: Date.now() + 120000, json: JSON.stringify(result) });
    }
    return result;
  }
  async function api(path, init = {}) {
    const current = await activeSession();
    if (!current?.token) throw new Error("Sign in with Google.");
    const result =
      path === "/v1/ai/plan" ? await extractionRequest(current, init) : await request(path, current.token, init);
    if (path === "/v1/me/events" && (init.method === "POST" || init.method === "DELETE")) {
      await chrome.storage.local.set({
        [EVENTS_UPDATED_KEY]: { accountId: current.user.id, revision: crypto.randomUUID() },
      });
    }
    return result;
  }
  (global.SnapCal ??= {}).googleAuth = {
    configured,
    signIn,
    signOut,
    verify,
    session,
    api,
    SESSION_KEY,
    REMEMBER_KEY,
    EVENTS_UPDATED_KEY,
  };
})(globalThis);
