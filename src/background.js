/**
 * Service worker. Responsibilities:
 *  - right-click menu, keyboard shortcut, and popup → start a snap
 *  - read highlighted text inside embedded frames
 *  - capture the visible tab for the screenshot preview
 *  - run OCR on screenshots and pasted images through an offscreen document, which also runs the
 *    on-device AI when it's turned on (Settings → On-device AI)
 *  - open Google Calendar links, or add events with one click through the Google Calendar API
 *    (when the user connected Calendar on the settings page), with Undo and a conflict check
 *  - log a privacy-safe analytics record, and keep the popup's Recent list (in memory only)
 *  - remember added events and category corrections as one-way fingerprints
 *  - open the admin dashboard
 *  - hand the bundled fonts to the page UI (see lib/font-files.js)
 *  - send the anonymous usage count, if it's set up and on (see lib/usage-reporter.js)
 */
importScripts(
  "lib/date-parser.js",
  "lib/time-zones.js",
  "lib/scheduling.js",
  "lib/recurrence.js",
  "lib/categories.js",
  "lib/fingerprints.js",
  "lib/category-memory.js",
  "lib/event-history.js",
  "lib/history-details.js",
  "lib/analytics.js",
  "lib/analytics-store.js",
  "lib/calendar-url.js",
  "lib/event-links.js",
  "lib/reminders.js",
  "lib/calendar-preferences.js",
  "lib/locale-preferences.js",
  "lib/recovery-store.js",
  "lib/ocr-languages.js",
  "lib/service-health.js",
  "lib/google-calendar.js",
  "lib/calendar-auth.js",
  "lib/travel.js",
  "lib/recent-captures.js",
  "lib/capture-safety.js",
  "ui/theme.js",
  "lib/font-files.js",
  "lib/settings.js",
  "lib/usage-config.js",
  "lib/usage-reporter.js",
  "lib/auth-config.js",
  "lib/google-auth.js",
  "lib/local-ai-models.js"
);

const {
  analytics,
  analyticsStore,
  calendarAuth,
  calendarPreferences,
  calendarUrl,
  categoryMemory,
  eventHistory,
  fingerprints,
  fontFiles,
  googleCalendar,
  recentCaptures,
  reminders,
  theme,
  timeZones,
  travel,
  settings,
  usageConfig,
  usageReporter,
} = globalThis.SnapCal;
const store = analyticsStore.createAnalyticsStore(chrome.storage.local);
const fingerprinter = fingerprints.createFingerprinter(chrome.storage.local);
const memoryStore = categoryMemory.createCategoryMemoryStore(chrome.storage.local, fingerprinter);
const addedEvents = eventHistory.createEventHistory(chrome.storage.local, fingerprinter);
// History's titles, and whether each event was only opened in a Calendar tab. On this computer only.
const historyDetails = globalThis.SnapCal.historyDetails.createHistoryDetails(chrome.storage.local);
const usage = createUsage();
const calendarPrefs = calendarPreferences.createPreferencesStore(chrome.storage.local);
const calendarAccess = calendarAuth.createCalendarAuth(/** @type {any} */ (chrome.identity));
const calendarClient = googleCalendar.createClient();
const recovery = globalThis.SnapCal.recoveryStore.createStore(chrome.storage.local);
const LOCALE_KEY = globalThis.SnapCal.localePreferences.KEY;
const localeSettings = async () =>
  globalThis.SnapCal.localePreferences.sanitize((await chrome.storage.local.get(LOCALE_KEY))[LOCALE_KEY]);
const runningJobs = new Set();
// The popup's Recent list lives in memory (session storage) and is gone when Chrome closes.
const recent = recentCaptures.createRecentCaptures(chrome.storage.session);

/** The anonymous usage count, or null if its server address is unusable (then nothing is sent). */
function createUsage() {
  try {
    return usageReporter.createUsageReporter({
      storage: chrome.storage.local,
      settingsStore: settings.createSettingsStore(chrome.storage.local),
      server: usageConfig.USAGE_SERVER,
      version: chrome.runtime.getManifest().version,
      // Only the computer's kind (mac, win, linux, cros), for the admin's device filter.
      platform: async () => (await chrome.runtime.getPlatformInfo()).os,
    });
  } catch (error) {
    console.warn("Usage count is off:", error.message);
    return null;
  }
}

/**
 * Counts this install as installed or active today. Never delays or breaks what the user is doing.
 * @param {boolean} used true when the extension was used, false when it was just installed
 * @param {Array<string|false|null|undefined>} [features] names from usageReporter.FEATURES used just now
 */
function reportUsage(used, features = []) {
  usage?.report({ used, features }).catch((error) => console.warn("Usage count not sent:", error.message));
}

// How each way of capturing an event is counted in analytics.
const INPUT_TYPE_BY_SOURCE = Object.freeze({
  highlight: "text",
  text: "text",
  syllabus: "syllabus",
  "calendar-file": "calendar-file",
  screenshot: "screenshot",
  image: "image",
});
// Features pages can report on their own (sharing, a syllabus .ics); adding events reports itself.
const REPORTABLE_FEATURES = Object.freeze(["share", "syllabus"]);
const MAX_TITLE_LENGTH = 500;
const MAX_TITLES_PER_REQUEST = 20;
const MAX_EVENTS_PER_ADD = 150; // a whole syllabus
// Undo can delete only events this extension created, and only for a while after.
const UNDO_KEY = "undoableEvents";
const UNDO_WINDOW_MS = 30 * 60 * 1000;
const CALENDAR_ACCOUNT_CACHE_MS = 30 * 1000;
// Set when the user connects Calendar on the settings page, cleared when they disconnect. Chrome can
// hand out a token silently once access was ever granted, so a token alone doesn't mean "connected".
const CALENDAR_CONNECTED_KEY = "calendarConnected";
// Travel blocks are gray ("Graphite") and remind you when it's time to leave.
const TRAVEL_COLOR_ID = "8";

// Order matters: each library loads after the ones it uses, and the entry point (main.js) loads last.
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
  "src/lib/local-ai-models.js",
  "src/lib/reader-vote.js",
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
  "src/content/main.js",
];

const MENU = Object.freeze({
  HIGHLIGHT: "snapcal-highlight",
  SCREENSHOT: "snapcal-screenshot",
  IMAGE: "snapcal-image",
  HIGHLIGHT_DIRECT: "snapcal-highlight-direct",
  SCREENSHOT_DIRECT: "snapcal-screenshot-direct",
  IMAGE_DIRECT: "snapcal-image-direct",
  DASHBOARD: "snapcal-dashboard",
});

// AUTO uses the highlighted text when there is some, and starts a screenshot otherwise.
// IMAGE reads one picture on the page (right-click → "Add event from this image").
const MODE = Object.freeze({ SCREENSHOT: "screenshot", HIGHLIGHT: "highlight", AUTO: "auto", IMAGE: "image" });
const COMMAND_START_SNAP = "start-snap";
const ERROR_BADGE_DURATION_MS = 4000;
const DEFAULT_ACTION_TITLE = "Add an event to Google Calendar";
const TOP_FRAME_ID = 0;

const OFFSCREEN_PATH = "src/offscreen/ocr.html";
const MAX_OCR_IMAGE_LENGTH = 40 * 1024 * 1024; // characters of data URL; far above any real crop

// ---------- Starting a snap ----------

/**
 * Briefly flags the toolbar icon when Chrome won't let extensions run on a page
 * (chrome:// pages, the Chrome Web Store, the built-in PDF viewer, etc.).
 * @param {number} tabId
 */
async function showUnsupportedPage(tabId) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#d93025" });
  await chrome.action.setBadgeText({ tabId, text: "!" });
  await chrome.action.setTitle({ tabId, title: "Chrome doesn't allow extensions on this page." });

  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
    chrome.action.setTitle({ tabId, title: DEFAULT_ACTION_TITLE }).catch(() => {});
  }, ERROR_BADGE_DURATION_MS);
}

/**
 * Injects the content scripts with instructions for which flow to run.
 * @param {chrome.tabs.Tab | undefined} tab
 * @param {{ mode: string, selectionText?: string, fromFrame?: boolean, srcUrl?: string, direct?: boolean }} request
 *   `direct`: skip the card (save straight away when Calendar is connected, otherwise open a filled-in tab)
 * @returns {Promise<boolean>} false when Chrome doesn't allow extensions on the page
 */
async function startSnap(tab, request) {
  if (tab?.id === undefined) return false;
  try {
    // Hand the request to main.js before it loads; it reads and clears this.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (pending) => {
        (globalThis.SnapCal ??= {}).pendingRequest = pending;
      },
      args: [request],
    });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_SCRIPTS });
    reportUsage(true);
    return true;
  } catch (error) {
    console.warn("GCal Add Event can't run on this page:", error.message);
    await showUnsupportedPage(tab.id);
    return false;
  }
}

/**
 * Reads the highlighted text inside an embedded frame, keeping its line breaks.
 * Chrome's own menu text flattens line breaks, so it's only the fallback (for
 * frames from other sites, which the extension isn't allowed to read).
 *
 * @param {number} tabId
 * @param {number} frameId
 * @param {string} menuText
 * @returns {Promise<string>}
 */
async function readFrameSelection(tabId, frameId, menuText) {
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      func: () => globalThis.getSelection()?.toString() ?? "",
    });
    return result?.result?.trim() || menuText;
  } catch {
    return menuText;
  }
}

/**
 * @param {chrome.contextMenus.OnClickData} info
 * @param {chrome.tabs.Tab | undefined} tab
 * @param {boolean} [direct] skip the card (see startSnap)
 */
async function startHighlight(info, tab, direct = false) {
  const menuText = info.selectionText ?? "";
  if (tab?.id === undefined || !info.frameId || info.frameId === TOP_FRAME_ID) {
    return startSnap(tab, { mode: MODE.HIGHLIGHT, selectionText: menuText, direct });
  }
  // The card always opens in the top page, even when the text was highlighted inside a frame.
  const selectionText = await readFrameSelection(tab.id, info.frameId, menuText);
  return startSnap(tab, { mode: MODE.HIGHLIGHT, selectionText, fromFrame: true, direct });
}

function openDashboard() {
  return chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
}

// ---------- Menus, shortcut, icon ----------

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    reportUsage(false);
    chrome.tabs.create({ url: chrome.runtime.getURL("src/personal/personal.html#overview") }).catch(() => {});
  }

  // Older versions kept titles, sites, and times in analytics, and readable words in learned
  // categories; rewrite both to what this version keeps.
  store.removeOldFields().catch((error) => console.warn("Couldn't update stored analytics:", error));
  memoryStore.removeOldEntries().catch((error) => console.warn("Couldn't update learned categories:", error));
  // Home's Setup checklist and Preferences are gone; forget what they saved.
  chrome.storage.local.remove(["productSetupChecks", "productReducedMotion", "directPreferences"]).catch(() => {});
  // The on-device AI downloads by itself after install and updates (Settings → Reading events).
  autoDownloadLocalAi().catch((error) => console.warn("The on-device AI didn't download:", error.message));

  // One item per way of capturing, whose next step (the card, a Calendar tab, or saving straight away) is
  // Settings → After a capture; and the same again "straight to Google Calendar", which skips the card.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU.HIGHLIGHT,
      title: "Add highlighted text to Google Calendar",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: MENU.HIGHLIGHT_DIRECT,
      title: "Add highlighted text straight to Google Calendar",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: MENU.SCREENSHOT,
      title: "Add a screenshot to Google Calendar",
      contexts: ["page", "image", "link", "frame", "video"],
    });
    chrome.contextMenus.create({
      id: MENU.SCREENSHOT_DIRECT,
      title: "Add a screenshot straight to Google Calendar",
      contexts: ["page", "image", "link", "frame", "video"],
    });
    chrome.contextMenus.create({
      id: MENU.IMAGE,
      title: "Add this image to Google Calendar",
      contexts: ["image"],
    });
    chrome.contextMenus.create({
      id: MENU.IMAGE_DIRECT,
      title: "Add this image straight to Google Calendar",
      contexts: ["image"],
    });
    chrome.contextMenus.create({
      id: MENU.DASHBOARD,
      title: "Analytics dashboard (admin)",
      contexts: ["action"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  switch (info.menuItemId) {
    case MENU.HIGHLIGHT:
      return startHighlight(info, tab);
    case MENU.HIGHLIGHT_DIRECT:
      return startHighlight(info, tab, true);
    case MENU.SCREENSHOT:
      return startSnap(tab, { mode: MODE.SCREENSHOT });
    case MENU.SCREENSHOT_DIRECT:
      return startSnap(tab, { mode: MODE.SCREENSHOT, direct: true });
    case MENU.IMAGE:
      return startSnap(tab, { mode: MODE.IMAGE, srcUrl: info.srcUrl ?? "" });
    case MENU.IMAGE_DIRECT:
      return startSnap(tab, { mode: MODE.IMAGE, srcUrl: info.srcUrl ?? "", direct: true });
    case MENU.DASHBOARD:
      return openDashboard();
    default:
      return undefined;
  }
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== COMMAND_START_SNAP) return;
  const targetTab = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  await startSnap(targetTab, { mode: MODE.AUTO });
});

// Chrome starting: finish a download it closed in the middle of, or one that waited (data saver, disk space).
chrome.runtime.onStartup.addListener(() => {
  autoDownloadLocalAi().catch((error) => console.warn("The on-device AI didn't download:", error.message));
});

// ---------- OCR and the on-device AI (the hidden offscreen page) ----------

let creatingOffscreenDocument = null;

const offscreenOpen = async () =>
  (
    await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)],
    })
  ).length > 0;

/** Opens the hidden page unless it's already open. */
async function ensureOffscreenDocument() {
  // Another request is opening it: wait until it has loaded.
  if (creatingOffscreenDocument) return creatingOffscreenDocument;
  if (await offscreenOpen()) return;

  // Two snaps at once must not both try to create it.
  creatingOffscreenDocument ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: ["WORKERS"],
      justification: "Reads the text in screenshots of events (OCR), and runs the on-device AI, on this computer.",
    })
    .finally(() => {
      creatingOffscreenDocument = null;
    });
  await creatingOffscreenDocument;
}

/**
 * @param {{ dataUrl?: unknown }} message
 * @returns {Promise<{ text: string, confidence: number, headline: string }>}
 */
async function handleOcr(message) {
  const { dataUrl } = message;
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/") || dataUrl.length > MAX_OCR_IMAGE_LENGTH) {
    throw new Error("No image to read.");
  }
  await ensureOffscreenDocument();
  const language = (await localeSettings()).ocrLanguage;
  const response = await chrome.runtime.sendMessage({ target: "offscreen", type: "OCR_RECOGNIZE", dataUrl, language });
  if (!response?.ok) throw new Error(response?.error ?? "Couldn't read the text in the image.");
  return { text: response.text, confidence: response.confidence, headline: response.headline ?? "" };
}

async function closeOffscreenDocument() {
  try {
    await chrome.offscreen.closeDocument();
  } catch {
    // Already closed.
  }
}

/** Sends a message to the hidden page, opening it first; throws its error. */
async function askOffscreen(message) {
  await ensureOffscreenDocument();
  const send = () => chrome.runtime.sendMessage({ ...message, target: "offscreen" }).catch(() => undefined);
  // A page this worker didn't open itself (before Chrome restarted the worker) may still be starting.
  const response = (await send()) ?? (await new Promise((resolve) => setTimeout(resolve, 500)).then(send));
  if (!response?.ok) throw new Error(response?.error ?? "The on-device AI didn't respond.");
  return response;
}

const localAiSettings = async () => {
  const { localAiModels } = globalThis.SnapCal;
  return localAiModels.sanitize((await chrome.storage.local.get(localAiModels.STORAGE_KEY))[localAiModels.STORAGE_KEY]);
};

// What this worker knows about the on-device AI without opening the hidden page: which models finished
// downloading, and why this computer can't run them, if it can't (then they never download by themselves).
const LOCAL_AI_STATE_KEY = "localAiState";
async function localAiState() {
  const raw = /** @type {any} */ ((await chrome.storage.local.get(LOCAL_AI_STATE_KEY))[LOCAL_AI_STATE_KEY]);
  const known = Object.keys(globalThis.SnapCal.localAiModels.MODELS);
  return {
    downloaded: Array.isArray(raw?.downloaded) ? raw.downloaded.filter((id) => known.includes(id)) : [],
    blocked: typeof raw?.blocked === "string" ? raw.blocked : "",
  };
}
async function updateLocalAiState(changes) {
  await chrome.storage.local.set({ [LOCAL_AI_STATE_KEY]: { ...(await localAiState()), ...changes } });
}

/**
 * Downloads the on-device AI by itself (after install, an update, or Chrome starting) unless it's off, or
 * this computer can't run it. The hidden page decides whether now suits (src/lib/local-ai-models.js).
 */
async function autoDownloadLocalAi() {
  const [{ mode }, state] = await Promise.all([localAiSettings(), localAiState()]);
  if (mode === "off" || state.blocked) return;
  const result = await askOffscreen({ type: "LOCAL_AI_AUTO_DOWNLOAD", mode });
  if (result.permanent) await updateLocalAiState({ blocked: result.reason });
  else if (!result.started) await closeOffscreenWhenIdle();
}

/** Closes the hidden page when neither OCR nor the on-device AI is using it. */
async function closeOffscreenWhenIdle() {
  const status = await chrome.runtime.sendMessage({ target: "offscreen", type: "LOCAL_AI_STATUS" }).catch(() => null);
  if (status?.ok && !status.download && !status.loaded?.length && !status.ocrBusy) await closeOffscreenDocument();
}

// ---------- Messages from the content script ----------

/** Google Calendar's day view for a date, for the Recent list. */
function dayLink(isoDate) {
  const [year, month, day] = String(isoDate).split("-").map(Number);
  return year ? `https://calendar.google.com/calendar/r/day/${year}/${month}/${day}` : "";
}

/**
 * Logs an added event: the privacy-safe analytics record, the "already added" fingerprint, the
 * popup's Recent list, the signed-in dashboard, and a category correction. Logging must never stop
 * the event itself, so failures are only reported.
 * @param {any} event
 * @param {string} source
 * @param {unknown} suggestedCategory
 * @param {string} link where the event can be seen in Google Calendar
 * @returns {Promise<EventRecord | null>}
 */
async function logAdded(event, source, suggestedCategory, link, { oneClick = false, recordId = "" } = {}) {
  if (!event || typeof event !== "object") return null;
  // The anonymous count learns only which feature was used ("syllabus", "one-click"), never the event.
  reportUsage(true, [source in INPUT_TYPE_BY_SOURCE && source, "added", oneClick && "oneClick"]);
  // Only the date, event date, category, and capture type are kept (see analytics.js).
  const record = analytics.createRecord(event, { inputType: INPUT_TYPE_BY_SOURCE[source] });
  if (recordId) record.id = recordId;
  // The title stays on this computer, for History. Without one-click add the event was only opened in a
  // Calendar tab, and whether it was saved there can't be seen, so History says it isn't confirmed.
  await historyDetails
    .remember(record.id, { title: event.title, opened: !oneClick })
    .catch((error) => console.warn("Couldn't save History's details:", error));
  try {
    await store.addRecords([record]);
    await addedEvents.remember(event, record.addedOn);
    if (globalThis.SnapCal.googleAuth.configured() && (await globalThis.SnapCal.googleAuth.session())) {
      await globalThis.SnapCal.googleAuth.api("/v1/me/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(analytics.accountRecord(record)),
      });
    }
  } catch (error) {
    console.warn("Couldn't save analytics record:", error);
  }
  await recent.add(event, { link }).catch((error) => console.warn("Couldn't update Recent:", error));
  await learnCategoryChoice(event, suggestedCategory);
  return record;
}

/**
 * @param {{ url: string, event?: any, source?: string, position?: number, suggestedCategory?: unknown, kind?: string }} message
 *   `position` orders several events added at once; only the first one's tab takes focus.
 *   `kind: "travel"` marks a travel block, which isn't a captured event (so it isn't logged).
 * @param {chrome.runtime.MessageSender} sender
 */
async function handleOpenCalendar(message, sender) {
  // Never open arbitrary URLs on a page's behalf; only Calendar's create page.
  if (!calendarUrl.isCalendarUrl(message.url)) throw new Error("Blocked an unexpected link.");

  const signedIn = await globalThis.SnapCal.googleAuth.session();
  const targetUrl = calendarUrl.withAccount(message.url, signedIn?.user?.email);
  const position = Number.isInteger(message.position) && message.position > 0 ? message.position : 0;
  const openerIndex = sender.tab?.index;
  await chrome.tabs.create({
    url: targetUrl,
    index: openerIndex === undefined ? undefined : openerIndex + 1 + position,
    active: position === 0,
  });
  // Logging an added event also counts the day's use (with which feature); a travel block only counts the use.
  if (message.kind === "travel") reportUsage(true);
  else await logAdded(message.event, message.source, message.suggestedCategory, dayLink(message.event?.date));
  if (message.kind !== "travel" && message.event)
    await recovery.receipt({
      mode: "opened",
      events: [globalThis.SnapCal.recoveryStore.cleanEvent(message.event)],
      created: [],
      email: "",
      calendarId: "",
      link: targetUrl,
    });
}

// ---------- One-click add (Google Calendar API) ----------

/** Pages of the extension itself (settings, popup), as opposed to content scripts on web pages. */
const isExtensionPage = (sender) =>
  sender.id === chrome.runtime.id && typeof sender.url === "string" && sender.url.startsWith(chrome.runtime.getURL(""));

let calendarAccountCache = { token: "", at: 0, email: "", calendars: /** @type {any[]} */ ([]) };

/** Cache metadata only, briefly and in memory, scoped to the current OAuth token. */
async function readCalendarAccount(fresh = false, interactive = false) {
  return calendarAccess.withToken(
    async (token) => {
      if (
        !fresh &&
        calendarAccountCache.token === token &&
        Date.now() - calendarAccountCache.at < CALENDAR_ACCOUNT_CACHE_MS
      )
        return { email: calendarAccountCache.email, calendars: calendarAccountCache.calendars };
      const [email, calendars] = await Promise.all([
        calendarClient.connectedEmail(token),
        calendarClient.listCalendars(token),
      ]);
      calendarAccountCache = { token, at: Date.now(), email, calendars };
      return { email, calendars };
    },
    { interactive }
  );
}

/** Whether the user connected Calendar here (and hasn't disconnected), and access still works. */
async function isCalendarConnected() {
  const flag = (await chrome.storage.local.get(CALENDAR_CONNECTED_KEY))[CALENDAR_CONNECTED_KEY] === true;
  return flag && calendarAccess.isConnected();
}

/** How events will be added, for the card and popup. Never shows a Google window. */
async function handleCalendarStatus() {
  const [preferences, connected, locale] = await Promise.all([
    calendarPrefs.get(),
    isCalendarConnected(),
    localeSettings(),
  ]);
  // Saving straight to Calendar follows the connection (the card can still open a tab instead).
  preferences.addMode = connected ? "direct" : "tab";
  const account = connected
    ? await readCalendarAccount()
    : { email: (await globalThis.SnapCal.googleAuth.session())?.user?.email || "", calendars: [] };
  return { preferences, connected, email: account.email, calendars: account.calendars, locale };
}

/** The connected account and its calendars, for the settings page. */
async function handleCalendarAccount() {
  if (!(await isCalendarConnected())) return { connected: false, email: "", calendars: [] };
  const { email, calendars } = await readCalendarAccount(true);
  return { connected: true, email, calendars };
}

/** Shows Google's consent window, then switches to one-click add. Settings page only. */
async function handleCalendarConnect(_message, sender) {
  if (!isExtensionPage(sender)) throw new Error("Connect Google Calendar from the settings page.");
  const { email, calendars } = await readCalendarAccount(true, true);
  await chrome.storage.local.set({ [CALENDAR_CONNECTED_KEY]: true });
  const preferences = await calendarPrefs.update({ addMode: "direct" });
  return { connected: true, email, calendars, preferences };
}

async function handleCalendarDisconnect(_message, sender) {
  if (!isExtensionPage(sender)) throw new Error("Disconnect Google Calendar from the settings page.");
  await chrome.storage.local.set({ [CALENDAR_CONNECTED_KEY]: false });
  await calendarAccess.disconnect();
  calendarAccountCache = { token: "", at: 0, email: "", calendars: [] };
  // Saving straight away needs the connection, so captures show the card again.
  const { afterCapture } = await calendarPrefs.get();
  const preferences = await calendarPrefs.update({
    addMode: "tab",
    ...(afterCapture === "save" ? { afterCapture: "card" } : {}),
  });
  return { connected: false, preferences };
}

/**
 * "You have Chem lab then" for the card, when one-click add and the check are on.
 * @param {{ event?: unknown, calendarId?: unknown }} message
 */
async function handleCalendarConflicts(message) {
  const preferences = await calendarPrefs.get();
  if (!preferences.checkConflicts || !message.event || !(await isCalendarConnected())) return { message: "" };
  const timeZone = timeZones.browserTimeZone();
  const window = googleCalendar.eventWindow(/** @type {any} */ (message.event), timeZone);
  if (!window) return { message: "" };
  const calendarId =
    typeof message.calendarId === "string" && message.calendarId ? message.calendarId : preferences.calendarId;
  const conflicts = await calendarAccess.withToken((token) =>
    calendarClient.findConflicts(token, [calendarId, "primary"], window)
  );
  return { message: googleCalendar.conflictMessage(conflicts, { timeZone }), count: conflicts.length };
}

// Keep concurrent saves and Undo from overwriting each other's authorization records.
let undoWrites = Promise.resolve();
function updateUndoable(update) {
  const next = undoWrites.then(async () => {
    const stored = (await chrome.storage.local.get(UNDO_KEY))[UNDO_KEY];
    const entries = (Array.isArray(stored) ? stored : []).filter((entry) => Date.now() - entry.at < UNDO_WINDOW_MS);
    await chrome.storage.local.set({ [UNDO_KEY]: update(entries) });
  });
  undoWrites = next.catch(() => {});
  return next;
}

/** @param {Array<{ id: string, calendarId: string }>} created @param {string} email */
async function rememberUndoable(created, email) {
  const now = Date.now();
  await updateUndoable((kept) =>
    [...kept, ...created.map(({ id, calendarId }) => ({ id, calendarId, email, at: now }))].slice(-500)
  );
}

/**
 * Adds events with one click: each into the chosen calendar, with its category's reminders, its color,
 * and its travel block. Everything is checked before anything is added.
 * @param {{ events?: unknown, source?: string, calendarId?: unknown, colorId?: unknown, jobId?: string, expectedEmail?: string }} message
 */
async function handleAddEvents(message) {
  const id = typeof message.jobId === "string" ? message.jobId : crypto.randomUUID();
  if (runningJobs.has(id)) throw new Error("This batch is already saving. See Drafts & History for progress.");
  if (runningJobs.size >= 5) throw new Error("Five batches are already saving. Wait for one to finish.");
  runningJobs.add(id);
  try {
    return await runAddEvents({ ...message, jobId: id });
  } finally {
    runningJobs.delete(id);
  }
}

async function runAddEvents(message) {
  if (!(await isCalendarConnected()))
    throw Object.assign(new Error("Connect Google Calendar in Settings before saving."), { code: "auth" });
  const email = await calendarAccess.withToken((token) => calendarClient.connectedEmail(token));
  if (!email) throw new Error("Couldn't verify the destination account. Reconnect Calendar.");
  const signedInEmail = (await globalThis.SnapCal.googleAuth.session())?.user?.email;
  if (signedInEmail && signedInEmail.toLowerCase() !== email.toLowerCase())
    throw Object.assign(
      new Error(
        `Calendar is connected as ${email}, but you are signed in as ${signedInEmail}. Reconnect Calendar in Settings with the same account before saving.`
      ),
      { code: "account_mismatch" }
    );
  if (message.expectedEmail && message.expectedEmail !== email)
    throw Object.assign(
      new Error("The destination Google account changed. Reopen review to confirm it before saving."),
      { code: "auth" }
    );
  const existing = (await recovery.list()).jobs.find((job) => job.id === message.jobId);
  if (existing && existing.email !== email)
    throw new Error("Reconnect the account that started this batch before resuming.");
  if (existing?.state === "saved")
    return { created: existing.created, recordIds: existing.recordIds, jobId: existing.id };
  const events = Array.isArray(message.events) ? message.events.slice(0, MAX_EVENTS_PER_ADD) : [];
  if (events.length === 0) throw new Error("Nothing to add.");
  const preferences = await calendarPrefs.get();
  const timeZone = timeZones.browserTimeZone();
  const calendarId =
    typeof message.calendarId === "string" && message.calendarId ? message.calendarId : preferences.calendarId;
  const colorId = calendarPreferences.COLOR_IDS.includes(/** @type {any} */ (message.colorId))
    ? /** @type {string} */ (message.colorId)
    : preferences.colorId;

  const plans =
    existing?.plans ??
    events.map((raw) => {
      const event = globalThis.SnapCal.recoveryStore.cleanEvent(raw);
      if (!calendarUrl.canOpenDirectly(event))
        throw new Error("Every event needs a title and valid date before saving.");
      const minutes = Number(event?.travelMinutes);
      const block = minutes > 0 ? travel.travelEvent(event, Math.min(minutes, 240)) : null;
      return {
        event,
        resource: googleCalendar.eventResource(event, {
          timeZone,
          colorId,
          reminders: reminders.remindersFor(event?.category, preferences.reminders),
        }),
        travel: block && googleCalendar.eventResource(block, { timeZone, colorId: TRAVEL_COLOR_ID, reminders: [0] }),
        created: null,
        travelCreated: null,
      };
    });

  // Known IDs let cleanup find even an insert whose response timed out.
  const attempted = [];
  for (const plan of plans) {
    if (existing?.state === "failed") {
      plan.resource.id = crypto.randomUUID().replaceAll("-", "");
      if (plan.travel) plan.travel.id = crypto.randomUUID().replaceAll("-", "");
    }
    plan.resource.id ||= crypto.randomUUID().replaceAll("-", "");
    plan.resource.extendedProperties = { private: { gcalAddEvent: plan.resource.id } };
    if (plan.travel) {
      plan.travel.id ||= crypto.randomUUID().replaceAll("-", "");
      plan.travel.extendedProperties = { private: { gcalAddEvent: plan.travel.id } };
    }
  }
  const job = {
    id: message.jobId,
    at: Date.now(),
    email,
    calendarId: existing?.calendarId ?? calendarId,
    source: message.source,
    plans,
    state: "saving",
    completed: 0,
    total: plans.length,
    created: [],
    recordIds: [],
  };
  const destination = job.calendarId;
  const checkpoint = async () => {
    job.completed = plans.filter((plan) => plan.created && (!plan.travel || plan.travelCreated)).length;
    await recovery.putJob(job);
  };
  await checkpoint();
  try {
    // A retry after an expired token skips whatever was already added.
    await calendarAccess.withToken(async (token) => {
      for (const plan of plans) {
        if (existing && plan.status !== "checked") {
          for (const [key, resource] of [
            ["created", plan.resource],
            ["travelCreated", plan.travel],
          ]) {
            if (!resource) continue;
            try {
              const live = await calendarClient.getEvent(token, destination, resource.id);
              if (live.status === "cancelled" || live.extendedProperties?.private?.gcalAddEvent !== resource.id)
                throw new Error("An original event was changed or deleted. Check Calendar before retrying.");
              plan[key] = { id: live.id, calendarId: destination, htmlLink: live.htmlLink || "" };
            } catch (error) {
              if (error.code !== "not-found") throw error;
              plan[key] = null;
            }
          }
          plan.status = "checked";
          await checkpoint();
        }
        if (!plan.created) {
          attempted.push({ id: plan.resource.id, calendarId: destination });
          plan.status = "saving";
          await checkpoint();
          plan.created = await calendarClient.insertEvent(token, destination, plan.resource);
          await checkpoint();
        }
        if (plan.travel && !plan.travelCreated) {
          attempted.push({ id: plan.travel.id, calendarId: destination });
          plan.travelCreated = await calendarClient.insertEvent(token, destination, plan.travel);
        }
        plan.status = "saved";
        await checkpoint();
      }
    });
  } catch (error) {
    if (!attempted.length) throw error;
    let cleanupFailed = false;
    const cleanup = [
      ...new Map(
        plans
          .flatMap((plan) =>
            [
              plan.created,
              plan.travelCreated,
              ...attempted.filter((item) => item.id === plan.resource.id || item.id === plan.travel?.id),
            ].filter(Boolean)
          )
          .map((item) => [item.id, item])
      ).values(),
    ];
    for (const item of cleanup) {
      try {
        await calendarAccess.withToken((token) => calendarClient.deleteEvent(token, item.calendarId, item.id));
      } catch {
        cleanupFailed = true;
      }
    }
    for (const plan of plans) {
      plan.status = cleanupFailed ? "uncertain" : "not-saved";
      if (!cleanupFailed) {
        plan.created = null;
        plan.travelCreated = null;
      }
    }
    job.state = cleanupFailed ? "needs-check" : "failed";
    job.error = cleanupFailed
      ? "Cleanup could not be confirmed. Resume checks the original IDs; it does not create new copies."
      : "Partial saves were removed. You can retry this batch.";
    await checkpoint();
    if (cleanupFailed) {
      await rememberUndoable(attempted, email);
      throw Object.assign(
        new Error(
          "Some events may have been saved. Check Google Calendar and remove partial saves before retrying. " +
            error.message
        ),
        { code: "partial" }
      );
    }
    throw Object.assign(new Error("The batch couldn't be saved; partial saves were removed. " + error.message), {
      code: "batch",
    });
  }
  const created = plans.flatMap((plan) => [plan.created, plan.travelCreated].filter(Boolean));
  await rememberUndoable(created, email);

  const records = [];
  for (const plan of plans) {
    const record = await logAdded(plan.event, message.source, plan.event?.suggestedCategory, plan.created.htmlLink, {
      oneClick: true,
      recordId: plan.resource.id,
    });
    if (record) records.push(record.id);
  }
  job.state = "saved";
  job.created = created;
  job.recordIds = records;
  await recovery.receipt({
    id: job.id,
    mode: "saved",
    email,
    calendarId: destination,
    created: plans.flatMap((plan) => [
      { ...plan.created, label: plan.event.title },
      ...(plan.travelCreated ? [{ ...plan.travelCreated, label: plan.travel.summary }] : []),
    ]),
    recordIds: records,
    events: plans.map((plan) => globalThis.SnapCal.recoveryStore.cleanEvent(plan.event)),
  });
  await checkpoint();
  return {
    created: created.map(({ id, calendarId: calendar, htmlLink }) => ({ id, calendarId: calendar, htmlLink })),
    recordIds: records,
    jobId: job.id,
  };
}

/**
 * Undo: deletes events this extension just added, and forgets them everywhere it logged them.
 * @param {{ created?: unknown, recordIds?: unknown, events?: unknown }} message
 */
async function handleUndoAdd(message) {
  if (!(await isCalendarConnected())) throw new Error("Reconnect Calendar before Undo.");
  const receipts = (await recovery.list()).receipts;
  const owningReceipts = receipts.filter(
    (receipt) =>
      receipt.mode === "saved" &&
      receipt.created?.some(
        (item) => Array.isArray(message.created) && message.created.some((entry) => entry.id === item.id)
      )
  );
  if (owningReceipts.length) {
    const email = await calendarAccess.withToken((token) => calendarClient.connectedEmail(token));
    if (owningReceipts.some((receipt) => email !== receipt.email))
      throw new Error("Reconnect the account shown on this receipt before Undo.");
  }
  const stored = (await chrome.storage.local.get(UNDO_KEY))[UNDO_KEY];
  const undoable = (Array.isArray(stored) ? stored : []).filter((entry) => Date.now() - entry.at < UNDO_WINDOW_MS);
  const requested = Array.isArray(message.created) ? message.created : [];
  const toDelete = requested.filter((item) =>
    undoable.some((entry) => entry.id === item?.id && entry.calendarId === item?.calendarId)
  );
  if (toDelete.length !== requested.length)
    throw new Error("This can no longer be undone. Delete it in Google Calendar.");
  const email = await calendarAccess.withToken((token) => calendarClient.connectedEmail(token));
  if (
    toDelete.some((item) => {
      const proof = undoable.find((entry) => entry.id === item.id && entry.calendarId === item.calendarId);
      return proof.email
        ? proof.email !== email
        : !owningReceipts.some(
            (receipt) =>
              receipt.email === email &&
              receipt.created.some((entry) => entry.id === item.id && entry.calendarId === item.calendarId)
          );
    })
  )
    throw new Error("Reconnect the original destination account before Undo.");
  await calendarAccess.withToken(async (token) => {
    for (const item of toDelete) await calendarClient.deleteEvent(token, item.calendarId, item.id);
  });
  await updateUndoable((entries) =>
    entries.filter((entry) => !toDelete.some((item) => item.id === entry.id && item.calendarId === entry.calendarId))
  );
  await recovery.undo(toDelete);

  const recordIds = new Set(owningReceipts.flatMap((receipt) => receipt.recordIds || []));
  try {
    await store.removeWhere((record) => recordIds.has(record.id));
    for (const event of owningReceipts.flatMap((receipt) => receipt.events || [])) {
      await addedEvents.forget(event);
      await recent.forget(event);
    }
    if (globalThis.SnapCal.googleAuth.configured() && (await globalThis.SnapCal.googleAuth.session())) {
      for (const id of recordIds) {
        await globalThis.SnapCal.googleAuth.api(`/v1/me/events?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      }
    }
  } catch (error) {
    console.warn("Couldn't forget the undone event everywhere:", error);
  }
  return {};
}

/** @param {unknown} value */
const asTitle = (value) => (typeof value === "string" ? value.slice(0, MAX_TITLE_LENGTH) : "");

/**
 * Learned categories for a list of titles (null where nothing was learned).
 * @param {{ titles?: unknown }} message
 */
async function handleSuggestCategories(message) {
  const titles = Array.isArray(message.titles) ? message.titles.slice(0, MAX_TITLES_PER_REQUEST).map(asTitle) : [];
  return { categories: await Promise.all(titles.map((title) => memoryStore.suggest(title))) };
}

/**
 * When the same event (title and date) was added before, if it was.
 * @param {{ title?: unknown, date?: unknown, calendarId?: string }} message
 */
async function handleCheckDuplicate(message) {
  const match = await addedEvents.find({ title: asTitle(message.title), date: message.date });
  const preferences = await calendarPrefs.get();
  if (preferences.liveDuplicates && message.date && message.title && (await isCalendarConnected())) {
    const copies = await calendarAccess.withToken((token) =>
      calendarClient.findDuplicates(
        token,
        typeof message.calendarId === "string" ? message.calendarId : preferences.calendarId,
        { title: asTitle(message.title), date: message.date, allDay: true },
        timeZones.browserTimeZone()
      )
    );
    if (copies.length) return { addedOn: match?.addedOn ?? "calendar", inCalendar: true };
  }
  return { addedOn: match?.addedOn ?? null };
}

async function recoveryMessage(message, sender) {
  if (!isExtensionPage(sender)) throw new Error("Open Drafts & History in the extension to manage stored data.");
  if (message.type === "RECOVERY_LIST") {
    const state = await recovery.list();
    return { ...state, jobs: state.jobs.map((job) => ({ ...job, running: runningJobs.has(job.id) })) };
  }
  if (message.type === "RECOVERY_CLEAR") {
    if (runningJobs.size) throw new Error("Wait for the active Calendar saves to finish before deleting local data.");
    await recovery.clear();
    return {};
  }
  if (message.type === "DRAFT_DELETE") {
    await recovery.deleteDraft(message.id);
    return {};
  }
  if (message.type === "BATCH_DELETE") {
    if (runningJobs.has(message.id)) throw new Error("This batch is still saving.");
    await recovery.deleteJob(message.id);
    return {};
  }
  if (message.type === "BATCH_RESUME") {
    const job = (await recovery.list()).jobs.find((entry) => entry.id === message.id);
    if (!job) throw new Error("This batch has expired.");
    return handleAddEvents({
      jobId: job.id,
      events: job.plans.map((plan) => plan.event),
      source: job.source,
      calendarId: job.calendarId,
    });
  }
  if (message.type === "EVENT_LOAD" || message.type === "EVENT_UPDATE") {
    if (!(await isCalendarConnected())) throw new Error("Reconnect Calendar before updating an event.");
    const receipt = (await recovery.list()).receipts.find((entry) => entry.id === message.receiptId && !entry.undone);
    const event = receipt?.created?.find((entry) => entry.id === message.id);
    if (!event) throw new Error("Only extension-created events in save history can be edited here.");
    const email = await calendarAccess.withToken((token) => calendarClient.connectedEmail(token));
    if (receipt.email !== email) throw new Error("Reconnect the account shown on this receipt.");
    const live = await calendarAccess.withToken((token) => calendarClient.getEvent(token, event.calendarId, event.id));
    if (live.extendedProperties?.private?.gcalAddEvent !== event.id || live.status === "cancelled")
      throw new Error("This event was deleted or is not an extension-created event.");
    if (message.type === "EVENT_LOAD") return { event: live };
    if (live.recurrence?.length || live.recurringEventId)
      throw new Error("Edit recurring series directly in Google Calendar.");
    if (!calendarUrl.canOpenDirectly(message.event) || calendarUrl.checkEvent(message.event).length)
      throw new Error("Correct the event title, date and time before updating.");
    const changes = googleCalendar.eventResource(message.event, { timeZone: timeZones.browserTimeZone() });
    delete changes.reminders; // Preserve notifications and other settings changed in Calendar.
    changes.description = message.event.details || "";
    changes.location = message.event.location || "";
    delete changes.recurrence; // Recurring series must be edited in Calendar, not overwritten by the simple editor.
    const updated = await calendarAccess.withToken((token) =>
      calendarClient.updateEvent(token, event.calendarId, event.id, changes, message.etag)
    );
    return { event: updated };
  }
  return {};
}

/**
 * Starts a snap on the active tab (from the popup).
 * @param {{ mode?: unknown }} message
 */
async function handleStartSnap(message) {
  /** @type {string[]} */
  const allowed = [MODE.AUTO, MODE.SCREENSHOT];
  const mode = allowed.includes(/** @type {string} */ (message.mode)) ? message.mode : MODE.AUTO;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!(await startSnap(tab, { mode: /** @type {string} */ (mode) }))) {
    throw new Error("Chrome doesn't let extensions run on this page.");
  }
  return {};
}

/**
 * Remembers a category correction (the user picked something other than the
 * suggestion), so similar titles get that category next time.
 * @param {{ title?: unknown, category?: unknown }} event
 * @param {unknown} suggestedCategory
 */
async function learnCategoryChoice(event, suggestedCategory) {
  if (typeof event.title !== "string" || typeof event.category !== "string") return;
  if (typeof suggestedCategory !== "string" || suggestedCategory === event.category) return;
  try {
    await memoryStore.learn(event.title, event.category);
  } catch (error) {
    console.warn("Couldn't save the category choice:", error);
  }
}

/** The font files, read once while the service worker runs. */
let bundledFonts = null;

/** The bundled fonts as base64, for the card and selection tool on web pages. */
async function handleGetFonts() {
  bundledFonts ??= fontFiles.readFonts(theme.FONT_FACES, async (file) => {
    const response = await fetch(chrome.runtime.getURL(file));
    if (!response.ok) throw new Error(`Couldn't read ${file}.`);
    return response.arrayBuffer();
  });
  try {
    return { fonts: await bundledFonts };
  } catch (error) {
    bundledFonts = null; // try again next time
    throw error;
  }
}

// Whether Gemini reads captures for the signed-in account; the server decides (preview list, key). Asked at
// most every few minutes. Without it, captures are read on this computer, and nothing is sent.
const AI_ACCESS_CACHE_MS = 5 * 60 * 1000;
let aiAccess = { userId: "", at: 0, available: false };

async function aiAvailable() {
  const auth = globalThis.SnapCal.googleAuth;
  const session = auth.configured() ? await auth.session() : null;
  if (!session) return false;
  if (aiAccess.userId === session.user.id && Date.now() - aiAccess.at < AI_ACCESS_CACHE_MS) return aiAccess.available;
  try {
    const state = await auth.api("/v1/ai/status");
    aiAccess = { userId: session.user.id, at: Date.now(), available: state?.available === true };
    return aiAccess.available;
  } catch {
    // The server can't say right now: this capture is read here, and the next one asks again.
    return false;
  }
}

/** What Gemini and the on-device AI are told about a capture: today, the time zone, and the preferences. */
async function extractionInput() {
  const prefs = await localeSettings();
  const timeZone = prefs.timeZone || timeZones.browserTimeZone();
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type).value;
  return {
    mode: "extract",
    today: `${part("year")}-${part("month")}-${part("day")}`,
    timeZone,
    dateOrder: prefs.dateOrder,
    duration: prefs.duration,
  };
}

/** @param {chrome.runtime.MessageSender} sender */
async function handleCapture(sender) {
  return globalThis.SnapCal.captureSafety.capture(chrome.tabs, sender.tab);
}

const MESSAGE_HANDLERS = {
  LOCAL_HEALTH: async (message, sender) => {
    if (isExtensionPage(sender)) globalThis.SnapCal.serviceHealth.report(message.service, message.status);
    return {};
  },
  CALENDAR_ALTERNATIVES: async (message) => {
    if (!(await isCalendarConnected())) throw new Error("Connect Calendar to check free times.");
    const preferences = await calendarPrefs.get();
    const zone = message.event?.timeZone || timeZones.browserTimeZone();
    const window = googleCalendar.eventWindow(message.event, zone);
    if (!window || message.event.repeat || message.event.recurrenceRules?.length)
      throw new Error("Free-time suggestions are for individual timed events. Review recurring series in Calendar.");
    const busy = await calendarAccess.withToken((token) =>
      calendarClient.busyWindow(
        token,
        [typeof message.calendarId === "string" ? message.calendarId : preferences.calendarId, "primary"],
        { start: window.start, end: new Date(window.end.getTime() + 8 * 3600000) },
        zone
      )
    );
    return { alternatives: globalThis.SnapCal.scheduling.alternatives(message.event, busy, window, zone) };
  },
  OCR_LANGUAGES: async (_message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage languages in Settings.");
    return { installed: await globalThis.SnapCal.ocrLanguages.installed() };
  },
  OCR_DOWNLOAD: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage languages in Settings.");
    await globalThis.SnapCal.ocrLanguages.download(message.language);
    return {};
  },
  OCR_REMOVE: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage languages in Settings.");
    await globalThis.SnapCal.ocrLanguages.remove(message.language);
    const prefs = await localeSettings();
    if (prefs.ocrLanguage === message.language)
      await chrome.storage.local.set({ [LOCALE_KEY]: { ...prefs, ocrLanguage: "eng" } });
    if (await offscreenOpen()) await chrome.runtime.sendMessage({ target: "offscreen", type: "OCR_RELEASE" });
    return {};
  },
  RECOVERY_LIST: recoveryMessage,
  RECOVERY_CLEAR: recoveryMessage,
  BATCH_DELETE: recoveryMessage,
  DRAFT_DELETE: recoveryMessage,
  BATCH_RESUME: recoveryMessage,
  EVENT_LOAD: recoveryMessage,
  EVENT_UPDATE: recoveryMessage,
  JOB_PROGRESS: async (message) => {
    const job = (await recovery.list()).jobs.find((entry) => entry.id === message.id);
    return { progress: job ? { completed: job.completed, total: job.total, state: job.state } : null };
  },
  DRAFT_SAVE: async (message) => {
    if (!(await localeSettings()).saveDrafts) return { draft: null };
    return {
      draft: await recovery.saveDraft(message.id, Array.isArray(message.events) ? message.events : [], message.source),
    };
  },
  DRAFT_COMPLETE: async (message) => {
    await recovery.deleteDraft(message.id);
    return {};
  },
  AI_AVAILABLE: async () => ({ available: await aiAvailable() }),
  AI_EXTRACT: async (message, sender) => {
    if (
      message.consent !== true ||
      typeof message.text !== "string" ||
      (!message.text.trim() && !message.media) ||
      message.text.length > 100000
    )
      throw new Error("Approve the selected text before sending it to Gemini. Maximum 100,000 characters.");
    const auth = globalThis.SnapCal.googleAuth;
    const [session, input] = await Promise.all([auth.session(), extractionInput()]);
    if (!session) throw new Error("Sign in on the GCal dashboard to use Gemini, then capture the event again.");
    // A daily or per-minute Gemini limit is marked "ai-limit", so the capture is read on this computer instead.
    const plan = await auth
      .api("/v1/ai/plan", {
        onProgress: (progress) => {
          if (!sender?.tab?.id || !message.requestId) return;
          chrome.tabs
            .sendMessage(
              sender.tab.id,
              {
                type: "AI_EXTRACTION_PROGRESS",
                requestId: message.requestId,
                completed: progress.completed,
                total: progress.total,
              },
              { frameId: sender.frameId ?? 0 }
            )
            .catch(() => {});
        },
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...input,
          text: message.text,
          ...(message.media ? { media: message.media } : {}),
          consent: true,
        }),
      })
      .catch((error) => {
        throw error?.status === 429 ? Object.assign(error, { code: "ai-limit" }) : error;
      });
    if ((await auth.session())?.user.id !== session.user.id)
      throw new Error("Your account changed during extraction. Capture the event again.");
    return { plan };
  },
  OPEN_AI_REVIEW: async (message) => {
    if (typeof message.text !== "string" || !message.text.trim() || message.text.length > 100000)
      throw new Error("Choose between 1 and 100,000 characters to review with AI.");
    const id = crypto.randomUUID();
    await chrome.storage.session.set({
      [`aiReview:${id}`]: { text: message.text, ...(message.media ? { media: message.media } : {}), at: Date.now() },
    });
    await chrome.tabs.create({ url: chrome.runtime.getURL(`src/import/import.html?aiReview=${id}#ai`) });
    return {};
  },
  OPEN_CALENDAR: async (message, sender) => {
    await handleOpenCalendar(message, sender);
    return {};
  },
  // History (My dashboard): the titles and "not confirmed" marks of the records it shows, dropping those of
  // records that no longer exist.
  HISTORY_DETAILS: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Open History in the extension.");
    const ids = Array.isArray(message.ids) ? message.ids.filter((id) => typeof id === "string") : [];
    return { details: await historyDetails.keepOnly(ids) };
  },
  // With Google Calendar connected, looks up the events that were only opened in a Calendar tab: found ones
  // were saved (and are marked so), and ones still missing come back as `missing`. A Calendar tab saves to the
  // main calendar, so that's the one searched. Only the newest 20 per call, so a long History stays quick.
  HISTORY_CHECK: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Open History in the extension.");
    if (!(await isCalendarConnected().catch(() => false))) return { checked: {} };
    const stored = await historyDetails.all();
    const unsure = (Array.isArray(message.records) ? message.records : [])
      .filter(
        (r) =>
          typeof r?.id === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(r.eventDate) &&
          stored[r.id]?.opened &&
          stored[r.id].title
      )
      .slice(0, 20);
    /** @type {Record<string, "saved"|"missing">} */
    const checked = {};
    await calendarAccess
      .withToken(async (token) => {
        for (const r of unsure) {
          const copies = await calendarClient.findDuplicates(
            token,
            "primary",
            { title: stored[r.id].title, date: r.eventDate, allDay: true },
            timeZones.browserTimeZone()
          );
          if (copies.length) await historyDetails.confirm(r.id);
          checked[r.id] = copies.length ? "saved" : "missing";
        }
      })
      .catch((error) => console.warn("Couldn't look up opened events in Google Calendar:", error));
    return { checked };
  },
  // Deletes one History record everywhere: this computer, the dashboard server, "already added", and Recent.
  // The event itself stays in Google Calendar.
  HISTORY_DELETE: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Open History in the extension.");
    const id = typeof message.id === "string" ? message.id : "";
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(id)) throw new Error("That history entry can't be deleted.");
    const { title = "" } = (await historyDetails.all())[id] ?? {};
    const event = { title, date: typeof message.eventDate === "string" ? message.eventDate : "" };
    if (globalThis.SnapCal.googleAuth.configured() && (await globalThis.SnapCal.googleAuth.session()))
      await globalThis.SnapCal.googleAuth.api(`/v1/me/events?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await store.removeWhere((record) => record.id === id);
    await historyDetails.forget(id);
    if (title) {
      await addedEvents.forget(event);
      await recent.forget(event);
    }
    return {};
  },
  REPORT_FEATURE: async (message) => {
    if (REPORTABLE_FEATURES.includes(/** @type {string} */ (message.feature))) reportUsage(true, [message.feature]);
    return {};
  },
  CALENDAR_STATUS: () => handleCalendarStatus(),
  CALENDAR_ACCOUNT: () => handleCalendarAccount(),
  CALENDAR_CONNECT: (message, sender) => handleCalendarConnect(message, sender),
  CALENDAR_DISCONNECT: (message, sender) => handleCalendarDisconnect(message, sender),
  CALENDAR_CONFLICTS: (message) => handleCalendarConflicts(message),
  ADD_EVENTS: (message) => handleAddEvents(message),
  UNDO_ADD: (message) => handleUndoAdd(message),
  CAPTURE_VISIBLE_TAB: async (_message, sender) => ({ dataUrl: await handleCapture(sender) }),
  OCR_IMAGE: (message) => handleOcr(message),
  SUGGEST_CATEGORIES: (message) => handleSuggestCategories(message),
  CHECK_DUPLICATE: (message) => handleCheckDuplicate(message),
  START_SNAP: (message) => handleStartSnap(message),
  GET_FONTS: () => handleGetFonts(),
  // The hidden page's OCR engine and on-device AI are both idle.
  OFFSCREEN_IDLE: async () => {
    await closeOffscreenDocument();
    return {};
  },
  LOCAL_AI_MODE: () => localAiSettings(),
  // A capture about to read with the on-device AI: the mode, the details the AI is told, and where its
  // progress goes. The capture then asks the hidden page itself, since reading can outlast this worker.
  // Until a model has downloaded, captures read with the built-in reader alone ("off").
  LOCAL_AI_PREPARE: async (_message, sender) => {
    const [{ mode }, state] = await Promise.all([localAiSettings(), localAiState()]);
    const { localAiModels } = globalThis.SnapCal;
    const ready = localAiModels.modelsFor(mode).some((model) => state.downloaded.includes(model.id));
    if (!ready) return { mode: "off" };
    await ensureOffscreenDocument();
    return {
      mode,
      input: await extractionInput(),
      route: sender.tab?.id === undefined ? null : { tabId: sender.tab.id, frameId: sender.frameId ?? 0 },
    };
  },
  // The hidden page's progress for a capture on a website, which only hears from tabs.sendMessage.
  LOCAL_AI_PROGRESS: async (message, sender) => {
    const route = message.route;
    if (sender.url !== chrome.runtime.getURL(OFFSCREEN_PATH) || !Number.isInteger(route?.tabId)) return {};
    chrome.tabs
      .sendMessage(route.tabId, { ...message, route: undefined }, { frameId: route.frameId ?? 0 })
      .catch(() => {});
    return {};
  },
  LOCAL_AI_STATUS: async (_message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage the on-device AI in Settings.");
    const status = await askOffscreen({ type: "LOCAL_AI_STATUS" });
    // The hidden page checks the files themselves; remember what it found for captures.
    await updateLocalAiState({ downloaded: status.downloaded });
    return {
      ...(await localAiSettings()),
      blocked: (await localAiState()).blocked,
      device: status.device,
      downloaded: status.downloaded,
      download: status.download,
    };
  },
  // Choosing Standard or Maximum accuracy downloads what's missing straight away; Off stops a download.
  LOCAL_AI_SET_MODE: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage the on-device AI in Settings.");
    const { localAiModels } = globalThis.SnapCal;
    const next = localAiModels.sanitize({ mode: message.mode });
    await chrome.storage.local.set({ [localAiModels.STORAGE_KEY]: next });
    if (next.mode === "off") {
      if (await offscreenOpen()) await askOffscreen({ type: "LOCAL_AI_STOP" });
      return next;
    }
    // The person chose it: try again even where an automatic download gave up.
    await updateLocalAiState({ blocked: "" });
    const status = await askOffscreen({ type: "LOCAL_AI_STATUS" });
    if (localAiModels.downloadSize(next.mode, status.downloaded) && !status.download)
      await askOffscreen({ type: "LOCAL_AI_DOWNLOAD", mode: next.mode });
    return next;
  },
  // A download's progress, from the hidden page to Settings (which hears it too); this keeps the result.
  LOCAL_AI_DOWNLOAD_PROGRESS: async (message, sender) => {
    if (sender.url !== chrome.runtime.getURL(OFFSCREEN_PATH)) return {};
    const state = await localAiState();
    if (message.done && Array.isArray(message.ids))
      await updateLocalAiState({ downloaded: [...new Set([...state.downloaded, ...message.ids])], blocked: "" });
    else if (message.error && message.permanent) await updateLocalAiState({ blocked: message.error });
    return {};
  },
  LOCAL_AI_DOWNLOAD: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage the on-device AI in Settings.");
    return { download: (await askOffscreen({ type: "LOCAL_AI_DOWNLOAD", mode: message.mode })).download };
  },
  LOCAL_AI_REMOVE: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Manage the on-device AI in Settings.");
    await askOffscreen({ type: "LOCAL_AI_REMOVE", ids: message.ids });
    const removed = Array.isArray(message.ids) ? message.ids : [];
    await updateLocalAiState({ downloaded: (await localAiState()).downloaded.filter((id) => !removed.includes(id)) });
    return {};
  },
  OPEN_DASHBOARD: async () => {
    await openDashboard();
    return {};
  },
  // The top bar's Sign in and Sign out, on pages without their own account controls (src/ui/app-nav.js).
  AUTH_SIGN_IN: async (message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Sign in from one of the extension's pages.");
    return {
      user: await globalThis.SnapCal.googleAuth.signIn({ remember: message.remember === true, intent: message.intent }),
    };
  },
  AUTH_SIGN_OUT: async (_message, sender) => {
    if (!isExtensionPage(sender)) throw new Error("Sign out from one of the extension's pages.");
    await globalThis.SnapCal.googleAuth.signOut();
    return {};
  },
  // The card on a website can't link to an extension page (Chrome blocks it), so it asks for one here.
  OPEN_SAVED_WORK: async (_message, sender) => {
    await chrome.tabs.create({
      url: chrome.runtime.getURL("src/workspace/workspace.html"),
      index: sender.tab?.index === undefined ? undefined : sender.tab.index + 1,
    });
    return {};
  },
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only the handlers listed above (not names every object has, like "toString").
  const handler = Object.hasOwn(MESSAGE_HANDLERS, message?.type) ? MESSAGE_HANDLERS[message.type] : null;
  if (!handler) return false;

  handler(message, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    // `code` lets callers tell "Calendar isn't connected" (fall back to a tab) from other failures.
    .catch((error) => sendResponse({ ok: false, error: error.message, code: error.code }));
  return true; // keep the channel open for the async response
});

// Turning off "Share anonymous usage count" deletes the install ID right away.
chrome.storage.onChanged.addListener((changes, area) => {
  const change = changes[settings.STORAGE_KEY];
  if (area !== "local" || !change) return;
  const turnedOff =
    /** @type {any} */ (change.newValue)?.shareUsage === false &&
    /** @type {any} */ (change.oldValue)?.shareUsage !== false;
  if (turnedOff) usage?.forget().catch((error) => console.warn("Couldn't forget the usage ID:", error.message));
});
