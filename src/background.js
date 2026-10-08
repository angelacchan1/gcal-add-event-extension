/**
 * Service worker. Responsibilities:
 *  - right-click menu, keyboard shortcut, and popup → start a snap
 *  - read highlighted text inside embedded frames
 *  - capture the visible tab for the screenshot preview
 *  - run OCR on screenshots and pasted images through an offscreen document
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
  "lib/recurrence.js",
  "lib/categories.js",
  "lib/fingerprints.js",
  "lib/category-memory.js",
  "lib/event-history.js",
  "lib/analytics.js",
  "lib/analytics-store.js",
  "lib/calendar-url.js",
  "lib/reminders.js",
  "lib/calendar-preferences.js",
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
  "lib/google-auth.js"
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
const usage = createUsage();
const calendarPrefs = calendarPreferences.createPreferencesStore(chrome.storage.local);
const calendarAccess = calendarAuth.createCalendarAuth(/** @type {any} */ (chrome.identity));
const calendarClient = googleCalendar.createClient();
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
  syllabus: "text",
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
const CALENDAR_LIST_CACHE_MS = 5 * 60 * 1000;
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
  "src/lib/reminders.js",
  "src/lib/google-calendar.js",
  "src/lib/travel.js",
  "vendor/qr/qrcode.js",
  "src/lib/share.js",
  "vendor/calendar/ical.js",
  "src/lib/calendar-export.js",
  "src/lib/settings.js",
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

/** Skip the extension card only when one complete, unambiguous draft was found. */
async function openSelectionDirectly(info, tab) {
  return startHighlight(info, tab, true);
}

function openDashboard() {
  return chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
}

// ---------- Menus, shortcut, icon ----------

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    reportUsage(false);
    // A first look at what it does and how to start (the Home page's capture walkthrough).
    chrome.tabs.create({ url: chrome.runtime.getURL("src/personal/personal.html#overview") }).catch(() => {});
  }

  // Older versions kept titles, sites, and times in analytics, and readable words in learned
  // categories; rewrite both to what this version keeps.
  store.removeOldFields().catch((error) => console.warn("Couldn't update stored analytics:", error));
  memoryStore.removeOldEntries().catch((error) => console.warn("Couldn't update learned categories:", error));

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU.HIGHLIGHT,
      title: "Highlighted text → Review and edit",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "selection-direct-calendar",
      title: "Highlighted text → Direct to Google Calendar",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: MENU.SCREENSHOT,
      title: "Screenshot → Review and edit",
      contexts: ["page", "image", "link", "frame", "video"],
    });
    chrome.contextMenus.create({
      id: "screenshot-direct-calendar",
      title: "Screenshot → Direct to Google Calendar",
      contexts: ["page", "image", "link", "frame", "video"],
    });
    chrome.contextMenus.create({
      id: MENU.IMAGE,
      title: "Add event from this image → Google Calendar",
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
    case "selection-direct-calendar":
      return openSelectionDirectly(info, tab).catch((error) => {
        console.warn("Direct Calendar open failed:", error);
        return undefined;
      });
    case MENU.HIGHLIGHT:
      return startHighlight(info, tab);
    case MENU.SCREENSHOT:
      return startSnap(tab, { mode: MODE.SCREENSHOT });
    case "screenshot-direct-calendar":
      return startSnap(tab, { mode: MODE.SCREENSHOT, direct: true });
    case MENU.IMAGE:
      return startSnap(tab, { mode: MODE.IMAGE, srcUrl: info.srcUrl ?? "" });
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

// ---------- OCR (reading text in screenshots) ----------

let creatingOffscreenDocument = null;

/** Opens the hidden OCR page unless it's already open. */
async function ensureOffscreenDocument() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)],
  });
  if (existing.length > 0) return;

  // Two snaps at once must not both try to create it.
  creatingOffscreenDocument ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: ["WORKERS"],
      justification: "Reads the text in screenshots of events (OCR) on this computer.",
    })
    .finally(() => {
      creatingOffscreenDocument = null;
    });
  await creatingOffscreenDocument;
}

/**
 * @param {{ dataUrl?: unknown }} message
 * @returns {Promise<{ text: string, confidence: number }>}
 */
async function handleOcr(message) {
  const { dataUrl } = message;
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/") || dataUrl.length > MAX_OCR_IMAGE_LENGTH) {
    throw new Error("No image to read.");
  }
  await ensureOffscreenDocument();
  const response = await chrome.runtime.sendMessage({ target: "offscreen", type: "OCR_RECOGNIZE", dataUrl });
  if (!response?.ok) throw new Error(response?.error ?? "Couldn't read the text in the image.");
  return { text: response.text, confidence: response.confidence };
}

async function closeOffscreenDocument() {
  try {
    await chrome.offscreen.closeDocument();
  } catch {
    // Already closed.
  }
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
async function logAdded(event, source, suggestedCategory, link, { oneClick = false } = {}) {
  if (!event || typeof event !== "object") return null;
  // The anonymous count learns only which feature was used ("syllabus", "one-click"), never the event.
  reportUsage(true, [source in INPUT_TYPE_BY_SOURCE && source, "added", oneClick && "oneClick"]);
  // Only the date, event date, category, and capture type are kept (see analytics.js).
  const record = analytics.createRecord(event, { inputType: INPUT_TYPE_BY_SOURCE[source] });
  try {
    await store.addRecord(record);
    await addedEvents.remember(event, record.addedOn);
    if (globalThis.SnapCal.googleAuth.configured() && (await globalThis.SnapCal.googleAuth.session())) {
      await globalThis.SnapCal.googleAuth.api("/v1/me/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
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

  const position = Number.isInteger(message.position) && message.position > 0 ? message.position : 0;
  const openerIndex = sender.tab?.index;
  await chrome.tabs.create({
    url: message.url,
    index: openerIndex === undefined ? undefined : openerIndex + 1 + position,
    active: position === 0,
  });
  // Logging an added event also counts the day's use (with which feature); a travel block only counts the use.
  if (message.kind === "travel") reportUsage(true);
  else await logAdded(message.event, message.source, message.suggestedCategory, dayLink(message.event?.date));
}

// ---------- One-click add (Google Calendar API) ----------

/** Pages of the extension itself (settings, popup), as opposed to content scripts on web pages. */
const isExtensionPage = (sender) =>
  sender.id === chrome.runtime.id && typeof sender.url === "string" && sender.url.startsWith(chrome.runtime.getURL(""));

let calendarListCache = { at: 0, calendars: /** @type {any[]} */ ([]) };

/** @param {boolean} [fresh] */
async function listCalendars(fresh = false) {
  if (!fresh && calendarListCache.calendars.length && Date.now() - calendarListCache.at < CALENDAR_LIST_CACHE_MS) {
    return calendarListCache.calendars;
  }
  const calendars = await calendarAccess.withToken((token) => calendarClient.listCalendars(token));
  calendarListCache = { at: Date.now(), calendars };
  return calendars;
}

/** Whether the user connected Calendar here (and hasn't disconnected), and access still works. */
async function isCalendarConnected() {
  const flag = (await chrome.storage.local.get(CALENDAR_CONNECTED_KEY))[CALENDAR_CONNECTED_KEY] === true;
  return flag && calendarAccess.isConnected();
}

/** How events will be added, for the card and popup. Never shows a Google window. */
async function handleCalendarStatus() {
  const preferences = await calendarPrefs.get();
  const connected = preferences.addMode === "direct" && (await isCalendarConnected());
  return { preferences, connected, calendars: connected ? await listCalendars().catch(() => []) : [] };
}

/** The connected account and its calendars, for the settings page. */
async function handleCalendarAccount() {
  if (!(await isCalendarConnected())) return { connected: false, email: "", calendars: [] };
  const [email, calendars] = await Promise.all([
    calendarAccess.withToken((token) => calendarClient.connectedEmail(token)),
    listCalendars(true),
  ]);
  return { connected: true, email, calendars };
}

/** Shows Google's consent window, then switches to one-click add. Settings page only. */
async function handleCalendarConnect(_message, sender) {
  if (!isExtensionPage(sender)) throw new Error("Connect Google Calendar from the settings page.");
  const email = await calendarAccess.withToken((token) => calendarClient.connectedEmail(token), { interactive: true });
  const calendars = await listCalendars(true);
  await chrome.storage.local.set({ [CALENDAR_CONNECTED_KEY]: true });
  const preferences = await calendarPrefs.update({ addMode: "direct" });
  return { connected: true, email, calendars, preferences };
}

async function handleCalendarDisconnect(_message, sender) {
  if (!isExtensionPage(sender)) throw new Error("Disconnect Google Calendar from the settings page.");
  await chrome.storage.local.set({ [CALENDAR_CONNECTED_KEY]: false });
  await calendarAccess.disconnect();
  calendarListCache = { at: 0, calendars: [] };
  return { connected: false, preferences: await calendarPrefs.update({ addMode: "tab" }) };
}

/**
 * "You have Chem lab then" for the card, when one-click add and the check are on.
 * @param {{ event?: unknown, calendarId?: unknown }} message
 */
async function handleCalendarConflicts(message) {
  const preferences = await calendarPrefs.get();
  if (preferences.addMode !== "direct" || !preferences.checkConflicts || !message.event) return { message: "" };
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

/** @param {Array<{ id: string, calendarId: string }>} created */
async function rememberUndoable(created) {
  const now = Date.now();
  const stored = (await chrome.storage.session.get(UNDO_KEY))[UNDO_KEY];
  const kept = (Array.isArray(stored) ? stored : []).filter((entry) => now - entry.at < UNDO_WINDOW_MS);
  await chrome.storage.session.set({
    [UNDO_KEY]: [...kept, ...created.map(({ id, calendarId }) => ({ id, calendarId, at: now }))].slice(-500),
  });
}

/**
 * Adds events with one click: each into the chosen calendar, with its category's reminders, its color,
 * and its travel block. Everything is checked before anything is added.
 * @param {{ events?: unknown, source?: string, calendarId?: unknown, colorId?: unknown }} message
 */
async function handleAddEvents(message) {
  const events = Array.isArray(message.events) ? message.events.slice(0, MAX_EVENTS_PER_ADD) : [];
  if (events.length === 0) throw new Error("Nothing to add.");
  const preferences = await calendarPrefs.get();
  const timeZone = timeZones.browserTimeZone();
  const calendarId =
    typeof message.calendarId === "string" && message.calendarId ? message.calendarId : preferences.calendarId;
  const colorId = calendarPreferences.COLOR_IDS.includes(/** @type {any} */ (message.colorId))
    ? /** @type {string} */ (message.colorId)
    : preferences.colorId;

  const plans = events.map((event) => {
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
    plan.resource.id = crypto.randomUUID().replaceAll("-", "");
    if (plan.travel) plan.travel.id = crypto.randomUUID().replaceAll("-", "");
  }
  try {
    // A retry after an expired token skips whatever was already added.
    await calendarAccess.withToken(async (token) => {
      for (const plan of plans) {
        if (!plan.created) {
          attempted.push({ id: plan.resource.id, calendarId });
          plan.created = await calendarClient.insertEvent(token, calendarId, plan.resource);
        }
        if (plan.travel && !plan.travelCreated) {
          attempted.push({ id: plan.travel.id, calendarId });
          plan.travelCreated = await calendarClient.insertEvent(token, calendarId, plan.travel);
        }
      }
    });
  } catch (error) {
    if (!attempted.length) throw error;
    let cleanupFailed = false;
    for (const item of attempted) {
      try {
        await calendarAccess.withToken((token) => calendarClient.deleteEvent(token, item.calendarId, item.id));
      } catch {
        cleanupFailed = true;
      }
    }
    if (cleanupFailed) {
      await rememberUndoable(attempted);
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
  await rememberUndoable(created);

  const records = [];
  for (const plan of plans) {
    const record = await logAdded(plan.event, message.source, plan.event?.suggestedCategory, plan.created.htmlLink, {
      oneClick: true,
    });
    if (record) records.push(record.id);
  }
  return {
    created: created.map(({ id, calendarId: calendar, htmlLink }) => ({ id, calendarId: calendar, htmlLink })),
    recordIds: records,
  };
}

/**
 * Undo: deletes events this extension just added, and forgets them everywhere it logged them.
 * @param {{ created?: unknown, recordIds?: unknown, events?: unknown }} message
 */
async function handleUndoAdd(message) {
  const stored = (await chrome.storage.session.get(UNDO_KEY))[UNDO_KEY];
  const undoable = (Array.isArray(stored) ? stored : []).filter((entry) => Date.now() - entry.at < UNDO_WINDOW_MS);
  const requested = Array.isArray(message.created) ? message.created : [];
  const toDelete = requested.filter((item) =>
    undoable.some((entry) => entry.id === item?.id && entry.calendarId === item?.calendarId)
  );
  if (toDelete.length !== requested.length)
    throw new Error("This can no longer be undone. Delete it in Google Calendar.");
  await calendarAccess.withToken(async (token) => {
    for (const item of toDelete) await calendarClient.deleteEvent(token, item.calendarId, item.id);
  });
  await chrome.storage.session.set({
    [UNDO_KEY]: undoable.filter((entry) => !toDelete.some((item) => item.id === entry.id)),
  });

  const recordIds = new Set(
    (Array.isArray(message.recordIds) ? message.recordIds : []).filter((id) => typeof id === "string")
  );
  try {
    await store.removeWhere((record) => recordIds.has(record.id));
    for (const event of Array.isArray(message.events) ? message.events.slice(0, MAX_EVENTS_PER_ADD) : []) {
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
 * @param {{ title?: unknown, date?: unknown }} message
 */
async function handleCheckDuplicate(message) {
  const match = await addedEvents.find({ title: asTitle(message.title), date: message.date });
  return { addedOn: match?.addedOn ?? null };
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

/** @param {chrome.runtime.MessageSender} sender */
async function handleCapture(sender) {
  return globalThis.SnapCal.captureSafety.capture(chrome.tabs, sender.tab);
}

const MESSAGE_HANDLERS = {
  GET_DIRECT_PREFERENCES: async () => ({
    preferences: (await chrome.storage.local.get("directPreferences")).directPreferences ?? {},
  }),
  OPEN_CALENDAR: async (message, sender) => {
    await handleOpenCalendar(message, sender);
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
  OCR_IDLE: async () => {
    await closeOffscreenDocument();
    return {};
  },
  OPEN_DASHBOARD: async () => {
    await openDashboard();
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
