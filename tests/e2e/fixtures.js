const { test: base, expect } = require("@playwright/test");
const manifest = require("../../manifest.json");

const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // E2E_DATE=2026-12-31T23:30:00 runs every test as if it were that moment, to catch date-dependent
    // bugs (month and year ends, the clock change, leap days, long dates like "Oct 19").
    if (process.env.E2E_DATE) await page.clock.setFixedTime(new Date(process.env.E2E_DATE));
    await page.addInitScript({ path: require.resolve("../../src/lib/recovery-store.js") });
    await page.addInitScript(
      ({ manifest }) => {
        const data = {
          local: JSON.parse(localStorage.getItem("mockChromeLocal") || "{}"),
          session: { adminUnlocked: true, ...JSON.parse(sessionStorage.getItem("mockChromeSession") || "{}") },
        };
        const listeners = [];
        const state = {
          user: { id: "tester", name: "Tester", email: "tester@example.com", role: "user" },
          cancel: false,
          connected: false,
          messages: [],
          createdTabs: [],
        };
        const storage = (area) => ({
          get: async (key) => {
            if (key === null || key === undefined) return { ...data[area] };
            const keys = typeof key === "string" ? [key] : Array.isArray(key) ? key : Object.keys(key);
            return structuredClone(Object.fromEntries(keys.map((name) => [name, data[area][name]])));
          },
          set: async (values) => {
            if (state.delaySave && Object.keys(values).some((key) => key.startsWith("savedHistoryView:"))) {
              await new Promise((resolve) => {
                state.releaseSave = resolve;
              });
            }
            const changes = Object.fromEntries(
              Object.entries(values).map(([key, newValue]) => [key, { oldValue: data[area][key], newValue }])
            );
            Object.assign(data[area], values);
            if (area === "local") localStorage.setItem("mockChromeLocal", JSON.stringify(data.local));
            else sessionStorage.setItem("mockChromeSession", JSON.stringify(data.session));
            listeners.forEach((fn) => fn(changes, area));
          },
          remove: async (key) => {
            for (const name of Array.isArray(key) ? key : [key]) delete data[area][name];
            if (area === "local") localStorage.setItem("mockChromeLocal", JSON.stringify(data.local));
            else sessionStorage.setItem("mockChromeSession", JSON.stringify(data.session));
            listeners.forEach((fn) => fn({ [key]: {} }, area));
          },
        });
        state.data = data;
        window.__mock = state;
        window.chrome = {
          runtime: {
            id: "test-extension",
            getManifest: () => manifest,
            getURL: (file) => location.origin + "/" + file,
            openOptionsPage: async () => {},
            onMessage: { addListener: () => {}, removeListener: () => {} },
            sendMessage: async (message) => {
              state.messages.push(message);
              const recovery = (state.recovery ??= window.SnapCal.recoveryStore.createStore(
                window.chrome.storage.local
              ));
              // Gemini is available unless a test turns it off (then the built-in reader reads captures).
              if (message.type === "AI_AVAILABLE") return { ok: true, available: window.__aiAvailable !== false };
              if (message.type === "AI_EXTRACT") {
                // Provider stand-in: tests verify consent/routing, not Gemini accuracy.
                const drafts = message.media
                  ? [
                      {
                        title: "Visual event",
                        date: "2027-04-22",
                        endDate: "2027-04-22",
                        startTime: "14:00",
                        endTime: "15:00",
                        allDay: false,
                      },
                    ]
                  : document.getElementById("tab-syllabus")?.getAttribute("aria-selected") === "true"
                    ? window.SnapCal.syllabus
                        .findItems(message.text)
                        .map((item) => window.SnapCal.syllabus.toDraft(item))
                    : window.SnapCal.eventParser.parseEvents(message.text);
                return {
                  ok: true,
                  plan: {
                    summary: "Mock Gemini extraction",
                    questions: drafts.some((draft) => !draft.date) ? ["Provide an event title and date."] : [],
                    events: drafts.filter((draft) => Boolean(draft.date)),
                  },
                };
              }
              if (message.type === "RECOVERY_LIST") return { ok: true, ...(await recovery.list()) };
              if (message.type === "DRAFT_SAVE")
                return { ok: true, draft: await recovery.saveDraft(message.id, message.events, message.source) };
              if (["DRAFT_COMPLETE", "DRAFT_DELETE"].includes(message.type)) {
                await recovery.deleteDraft(message.id);
                return { ok: true };
              }
              if (message.type === "RECOVERY_CLEAR") {
                await recovery.clear();
                return { ok: true };
              }
              if (message.type === "OCR_LANGUAGES") return { ok: true, installed: [] };
              const calendars = [{ id: "primary", name: "My calendar", primary: true, color: "#1a73e8" }];
              if (message.type === "CALENDAR_CONNECT") state.connected = true;
              if (message.type === "CALENDAR_DISCONNECT") {
                state.connected = false;
                // Like the background: saving straight away needs the connection, so captures show the card again.
                const stored = data.local.calendarPreferences;
                if (stored?.afterCapture === "save")
                  await storage("local").set({ calendarPreferences: { ...stored, afterCapture: "card" } });
              }
              if (
                ["CALENDAR_ACCOUNT", "CALENDAR_CONNECT", "CALENDAR_DISCONNECT", "CALENDAR_STATUS"].includes(
                  message.type
                )
              ) {
                return {
                  ok: true,
                  connected: state.connected,
                  email: state.connected ? state.user.email : "",
                  calendars,
                  locale: data.local.localePreferences,
                  preferences: {
                    addMode: state.connected ? "direct" : "tab",
                    afterCapture: data.local.calendarPreferences?.afterCapture ?? "card",
                    calendarId: "primary",
                    colorId: "",
                    reminders: {
                      fitness: null,
                      "before-lunch": null,
                      academic: null,
                      social: null,
                      work: null,
                      other: null,
                    },
                    travel: { autoOn: false, minutes: 15 },
                  },
                };
              }
              if (message.type === "SUGGEST_CATEGORIES") return { ok: true, categories: [] };
              if (message.type === "GET_RECENT") return { ok: true, events: [] };
              if (message.type === "HISTORY_DETAILS") return { ok: true, details: window.__historyDetails ?? {} };
              if (message.type === "HISTORY_CHECK") return { ok: true, checked: window.__historyChecked ?? {} };
              if (message.type === "HISTORY_DELETE") (window.__historyDeleted ??= []).push(message.id);
              return { ok: true };
            },
          },
          storage: {
            local: storage("local"),
            session: storage("session"),
            onChanged: {
              addListener: (fn) => listeners.push(fn),
              removeListener: (fn) => {
                const index = listeners.indexOf(fn);
                if (index >= 0) listeners.splice(index, 1);
              },
            },
          },
          identity: {
            getRedirectURL: () => "https://gmhopmfkaekljlpkpmkkehdpfnlmkckc.chromiumapp.org/google",
            launchWebAuthFlow: async ({ url }) => {
              if (state.cancel) throw new Error("Google sign-in was cancelled.");
              const auth = new URL(url);
              return `${auth.searchParams.get("redirect_uri")}?code=test-code&state=${auth.searchParams.get("state")}`;
            },
            getAuthToken: async () => {
              if (state.cancel) throw new Error("Google sign-in was cancelled.");
              return { token: "test-token" };
            },
            removeCachedAuthToken: async () => {},
          },
          permissions: { request: async () => true },
          commands: { getAll: async () => [{ name: "start-snap", shortcut: "Ctrl+Shift+4" }] },
          tabs: {
            query: async () => [{ url: "https://example.com/event" }],
            create: async (details) => state.createdTabs.push(details),
          },
        };
        const realFetch = window.fetch.bind(window);
        window.fetch = async (url, init) => {
          if (!String(url).includes(".workers.dev/")) return realFetch(url, init);
          if (String(url).includes("/v1/auth/config"))
            return Response.json({ clientId: "web.apps.googleusercontent.com" });
          if (String(url).includes("/v1/auth/exchange")) {
            const options = JSON.parse(init.body);
            const isNewAccount = state.accountKnown !== true && options.intent === "signup";
            state.accountKnown = true;
            return Response.json({
              token: "sc_session_" + "a".repeat(64),
              user: { ...state.user, isNewAccount },
              expiresAt: Date.now() + 86400000,
            });
          }
          if (String(url).includes("/v1/auth/logout")) return new Response(null, { status: 204 });
          if (String(url).includes("/v1/ai/status")) return Response.json({ available: true, preview: true });
          if (String(url).includes("/v1/me/account")) return new Response(null, { status: 204 });
          if (String(url).includes("/v1/auth/me")) return Response.json(state.user);
          if (String(url).includes("/v1/ops"))
            return state.user.role === "admin"
              ? Response.json({ rows: [], alerts: [], coverage: "Best-effort status counters." })
              : Response.json({ error: "Admin access required" }, { status: 403 });
          if (String(url).includes("/v1/me/events")) {
            // Lets a test make the records arrive after the sign-in check, like a slow connection.
            if (window.__eventsDelay) await new Promise((resolve) => setTimeout(resolve, window.__eventsDelay));
            return Response.json([
              {
                id: "record-1",
                eventDate: "2026-10-22",
                addedOn: "2026-10-06",
                category: "work",
                inputType: "screenshot",
              },
            ]);
          }
          return Response.json({ error: "Statistics unavailable in UI fixture" }, { status: 503 });
        };
        // Test-only: expose the closed root so Playwright can inspect the real review card.
        const attach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (options) {
          return attach.call(this, { ...options, mode: "open" });
        };
      },
      { manifest }
    );
    await page.addLocatorHandler(page.locator(".account-login-dialog"), async (dialog) => {
      await dialog.getByRole("button", { name: "Continue with Google" }).click();
    });
    await use(page);
    expect(errors, "Uncaught browser errors").toEqual([]);
  },
});

/** Signs in from the top bar (on Home, its Sign in presses the page's own). */
async function signIn(page) {
  await page.locator("#app-sign-in").click();
  await expect(page.locator("#planner-view")).toBeVisible();
}
async function signOut(page) {
  await page.locator("#app-account-button").click();
  await page.locator("#app-account-menu").getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator("#app-sign-in")).toBeVisible();
}
async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
/** Opens a view of the home page: by its tab in My dashboard's header, or by its address (Home has no tabs). */
async function clickTab(page, view) {
  const tab = page.locator(`#tab-${view}`);
  if (await tab.isVisible()) await tab.click();
  else await page.evaluate((name) => (location.hash = name), view);
}
// The content scripts, in the order the background injects them, for tests that run the in-page card on a web page.
const CONTENT_SCRIPTS = [
  "src/lib/date-parser.js",
  "src/lib/time-zones.js",
  "src/lib/recurrence.js",
  "src/lib/event-text.js",
  "src/lib/event-parser.js",
  "src/lib/alternatives.js",
  "src/lib/categories.js",
  "src/lib/calendar-url.js",
  "src/lib/event-links.js",
  "src/lib/reminders.js",
  "src/lib/google-calendar.js",
  "src/lib/travel.js",
  "vendor/qr/qrcode.js",
  "src/lib/share.js",
  "vendor/calendar/ical.js",
  "src/lib/calendar-export.js",
  "src/lib/settings.js",
  "src/lib/locale-preferences.js",
  "src/lib/calendar-actions.js",
  "src/lib/structured-data.js",
  "src/lib/selection-geometry.js",
  "src/lib/event-summary.js",
  "src/lib/dom.js",
  "src/ui/theme.js",
  "src/lib/font-files.js",
  "src/content/text-extractor.js",
  "src/content/screenshot.js",
  "src/content/page-events.js",
  "src/content/selection-overlay.js",
  "src/content/progress.js",
  "src/content/card-widgets.js",
  "src/content/event-panel.js",
];
module.exports = { test, expect, signIn, signOut, noOverflow, clickTab, CONTENT_SCRIPTS };
