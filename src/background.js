/**
 * Service worker. Responsibilities:
 *  - right-click menu, keyboard shortcut, and popup → start a snap
 *  - read highlighted text inside embedded frames
 *  - capture the visible tab for the screenshot preview
 *  - run OCR on screenshots and pasted images through an offscreen document
 *  - open Google Calendar links and log a privacy-safe analytics record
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
  calendarUrl,
  categoryMemory,
  eventHistory,
  fingerprints,
  fontFiles,
  theme,
  settings,
  usageConfig,
  usageReporter,
} = globalThis.SnapCal;
const store = analyticsStore.createAnalyticsStore(chrome.storage.local);
const fingerprinter = fingerprints.createFingerprinter(chrome.storage.local);
const memoryStore = categoryMemory.createCategoryMemoryStore(chrome.storage.local, fingerprinter);
const addedEvents = eventHistory.createEventHistory(chrome.storage.local, fingerprinter);
const usage = createUsage();

/** The anonymous usage count, or null if its server address is unusable (then nothing is sent). */
function createUsage() {
  try {
    return usageReporter.createUsageReporter({
      storage: chrome.storage.local,
      settingsStore: settings.createSettingsStore(chrome.storage.local),
      server: usageConfig.USAGE_SERVER,
      version: chrome.runtime.getManifest().version,
    });
  } catch (error) {
    console.warn("Usage count is off:", error.message);
    return null;
  }
}

/**
 * Counts this install as installed or active today. Never delays or breaks what the user is doing.
 * @param {boolean} used true when the extension was used, false when it was just installed
 */
function reportUsage(used) {
  usage?.report({ used }).catch((error) => console.warn("Usage count not sent:", error.message));
}

// How each way of capturing an event is counted in analytics.
const INPUT_TYPE_BY_SOURCE = Object.freeze({
  highlight: "text",
  text: "text",
  screenshot: "screenshot",
  image: "image",
});
const MAX_TITLE_LENGTH = 500;
const MAX_TITLES_PER_REQUEST = 20;

// Order matters: each library loads after the ones it uses, and the entry point (main.js) loads last.
const CONTENT_SCRIPTS = [
  "src/lib/date-parser.js",
  "src/lib/time-zones.js",
  "src/lib/recurrence.js",
  "src/lib/event-text.js",
  "src/lib/event-parser.js",
  "src/lib/categories.js",
  "src/lib/calendar-url.js",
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
 * @param {{ mode: string, selectionText?: string }} request
 */
/**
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
  if (details.reason === "install") reportUsage(false);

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

/**
 * @param {{ url: string, event?: object, source?: string, position?: number, suggestedCategory?: unknown }} message
 *   `position` orders several events added at once; only the first one's tab takes focus.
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
  reportUsage(true);

  // Logging must never stop the user's event from opening, so failures are only reported.
  // Only the date, event date, category, and capture type are kept (see analytics.js).
  if (message.event && typeof message.event === "object") {
    const record = analytics.createRecord(message.event, { inputType: INPUT_TYPE_BY_SOURCE[message.source] });
    try {
      await store.addRecord(record);
      await addedEvents.remember(message.event, record.addedOn);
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
    await learnCategoryChoice(message.event, message.suggestedCategory);
  }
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
  const handler = MESSAGE_HANDLERS[message?.type];
  if (!handler) return false;

  handler(message, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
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
