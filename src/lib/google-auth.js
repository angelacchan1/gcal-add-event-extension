(function (global) {
  "use strict";
  const SESSION_KEY = "googleDashboardSession";
  const EVENTS_UPDATED_KEY = "accountEventsUpdated";
  let logoutRevision = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[SESSION_KEY] && !changes[SESSION_KEY].newValue) logoutRevision++;
  });
  function server() {
    const url = new URL(global.SnapCal.authConfig.SERVER);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/")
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
      signal: init.signal ?? AbortSignal.timeout(path === "/v1/ai/plan" ? 30000 : 15000),
    }).catch((error) => {
      report(0);
      throw error;
    });
    if (!response.ok) {
      report(response.status);
      const body = await response.json().catch(() => ({}));
      if (response.status === 401 && (await session())?.token === token) {
        await chrome.storage.session.remove(SESSION_KEY);
        await chrome.identity.removeCachedAuthToken({ token });
      }
      if (path === "/v1/ai/plan" && response.status === 404)
        throw new Error("AI assistance isn’t available yet. Local import still works.");
      throw new Error(body.error ?? `The server answered ${response.status}.`);
    }
    return response.status === 204 ? null : response.json();
  }
  /**
   * Chrome's sign-in errors in words a person can act on. Other Chromium browsers (Edge, Brave, Opera) don't have
   * Chrome's Google sign-in; adding events works there anyway.
   * @param {unknown} error
   */
  function signInProblem(error) {
    const message = String(/** @type {any} */ (error)?.message ?? "");
    if (/not supported|unsupported|not available/i.test(message))
      return "Google sign-in needs Google Chrome. In this browser, adding events still works; the dashboards don't.";
    if (/browser sign-?in|turned off|signin is disabled/i.test(message))
      return "Turn on Chrome sign-in (Chrome Settings → You and Google) to sign in. Adding events works without it.";
    if (/did not approve|cancel|closed/i.test(message)) return "Google sign-in was cancelled.";
    return message || "Google sign-in didn't work. Please try again.";
  }
  async function signIn() {
    const revision = logoutRevision;
    if (!configured()) throw new Error("Google sign-in is not configured yet. Contact the extension owner.");
    let result;
    try {
      result = await chrome.identity.getAuthToken({ interactive: true });
    } catch (error) {
      throw new Error(signInProblem(error));
    }
    const token = typeof result === "string" ? result : result.token;
    if (!token) throw new Error("Google sign-in was cancelled.");
    try {
      const user = await request("/v1/auth/me", token);
      if (revision !== logoutRevision) throw new Error("Sign-in was cancelled by sign-out. Please try again.");
      await chrome.storage.session.set({ [SESSION_KEY]: { token, user } });
      return user;
    } catch (error) {
      await chrome.identity.removeCachedAuthToken({ token });
      throw error;
    }
  }
  /** @returns {Promise<{token: string, user: {id: string, email: string, name: string, role: string}} | null>} */
  async function session() {
    return /** @type {any} */ ((await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] ?? null);
  }
  async function verify() {
    const revision = logoutRevision;
    if (!configured()) return null;
    const current = await session();
    if (!current?.token) return null;
    const user = await request("/v1/auth/me", current.token);
    // Verification must never recreate a session removed in another tab.
    if (revision !== logoutRevision || (await session())?.token !== current.token) return null;
    return user;
  }
  async function signOut() {
    logoutRevision++;
    const current = await session();
    await chrome.storage.session.remove(SESSION_KEY);
    if (current?.token) await chrome.identity.removeCachedAuthToken({ token: current.token });
  }
  async function api(path, init = {}) {
    const current = await session();
    if (!current?.token) throw new Error("Sign in with Google.");
    const result = await request(path, current.token, init);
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
    EVENTS_UPDATED_KEY,
  };
})(globalThis);
