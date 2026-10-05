/**
 * Service worker. Responsibilities:
 *  - right-click menu, keyboard shortcut, and toolbar icon → start a snap
 *  - read highlighted text inside embedded frames
 *  - capture the visible tab for the screenshot preview
 *  - run OCR on screenshots through an offscreen document
 *  - open validated Google Calendar links and log the event for analytics
 *  - open the admin dashboard
 */
importScripts(
  "lib/date-parser.js",
  "lib/time-zones.js",
  "lib/recurrence.js",
  "lib/categories.js",
  "lib/category-memory.js",
  "lib/analytics.js",
  "lib/analytics-store.js",
  "lib/calendar-url.js"
);

const { analytics, analyticsStore, calendarUrl, categoryMemory } = globalThis.SnapCal;
const store = analyticsStore.createAnalyticsStore(chrome.storage.local);
const memoryStore = categoryMemory.createCategoryMemoryStore(chrome.storage.local);

// Order matters: each library loads after the ones it uses, and the entry point (main.js) loads last.
const CONTENT_SCRIPTS = [
  "src/lib/date-parser.js",
  "src/lib/time-zones.js",
  "src/lib/recurrence.js",
  "src/lib/event-parser.js",
  "src/lib/categories.js",
  "src/lib/category-memory.js",
  "src/lib/analytics.js",
  "src/lib/analytics-store.js",
  "src/lib/calendar-url.js",
  "src/lib/settings.js",
  "src/lib/structured-data.js",
  "src/lib/selection-geometry.js",
  "src/lib/event-summary.js",
  "src/lib/dom.js",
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
  DASHBOARD: "snapcal-dashboard",
});

// AUTO uses the highlighted text when there is some, and starts a screenshot otherwise.
const MODE = Object.freeze({ SCREENSHOT: "screenshot", HIGHLIGHT: "highlight", AUTO: "auto" });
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
async function startSnap(tab, request) {
  if (tab?.id === undefined) return;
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
  } catch (error) {
    console.warn("GCal Add Event can't run on this page:", error.message);
    await showUnsupportedPage(tab.id);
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
async function startHighlight(info, tab) {
  const menuText = info.selectionText ?? "";
  if (tab?.id === undefined || !info.frameId || info.frameId === TOP_FRAME_ID) {
    return startSnap(tab, { mode: MODE.HIGHLIGHT, selectionText: menuText });
  }
  // The card always opens in the top page, even when the text was highlighted inside a frame.
  const selectionText = await readFrameSelection(tab.id, info.frameId, menuText);
  return startSnap(tab, { mode: MODE.HIGHLIGHT, selectionText, fromFrame: true });
}

function openDashboard() {
  return chrome.runtime.openOptionsPage();
}

// ---------- Menus, shortcut, icon ----------

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU.HIGHLIGHT,
      title: "Add “%s” to Google Calendar",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: MENU.SCREENSHOT,
      title: "Screenshot an event → Google Calendar",
      contexts: ["page", "image", "link", "frame", "video"],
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
    case MENU.SCREENSHOT:
      return startSnap(tab, { mode: MODE.SCREENSHOT });
    case MENU.DASHBOARD:
      return openDashboard();
    default:
      return undefined;
  }
});

chrome.action.onClicked.addListener((tab) => startSnap(tab, { mode: MODE.AUTO }));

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
 * @param {{ url: string, event?: object, source?: string, position?: number }} message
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

  // Logging must never stop the user's event from opening, so failures are only reported.
  if (message.event) {
    try {
      await store.addRecord(
        analytics.createRecord(message.event, { source: message.source, pageUrl: sender.tab?.url ?? sender.url })
      );
    } catch (error) {
      console.warn("Couldn't save analytics record:", error);
    }
    await learnCategoryChoice(message.event, message.suggestedCategory);
  }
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

/** @param {chrome.runtime.MessageSender} sender */
async function handleCapture(sender) {
  if (sender.tab?.windowId === undefined) throw new Error("No tab to capture.");
  return chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" });
}

const MESSAGE_HANDLERS = {
  OPEN_CALENDAR: async (message, sender) => {
    await handleOpenCalendar(message, sender);
    return {};
  },
  CAPTURE_VISIBLE_TAB: async (_message, sender) => ({ dataUrl: await handleCapture(sender) }),
  OCR_IMAGE: (message) => handleOcr(message),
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
