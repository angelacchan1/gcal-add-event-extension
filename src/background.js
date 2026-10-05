/**
 * Service worker. Responsibilities:
 *  - right-click menu, keyboard shortcut, and toolbar icon → start a snap
 *  - capture the visible tab for the screenshot preview
 *  - open validated Google Calendar links and log the event for analytics
 *  - open the admin dashboard
 */
importScripts("lib/categories.js", "lib/analytics.js", "lib/analytics-store.js", "lib/calendar-url.js");

const { analytics, analyticsStore, calendarUrl } = globalThis.SnapCal;
const store = analyticsStore.createAnalyticsStore(chrome.storage.local);

// Order matters: libraries first, the entry point (main.js) last.
const CONTENT_SCRIPTS = [
  "src/lib/date-parser.js",
  "src/lib/event-parser.js",
  "src/lib/categories.js",
  "src/lib/calendar-url.js",
  "src/lib/dom.js",
  "src/content/text-extractor.js",
  "src/content/screenshot.js",
  "src/content/selection-overlay.js",
  "src/content/event-panel.js",
  "src/content/main.js",
];

const MENU = Object.freeze({
  HIGHLIGHT: "snapcal-highlight",
  SCREENSHOT: "snapcal-screenshot",
  DASHBOARD: "snapcal-dashboard",
});

const MODE = Object.freeze({ SCREENSHOT: "screenshot", HIGHLIGHT: "highlight" });
const COMMAND_START_SNAP = "start-snap";
const ERROR_BADGE_DURATION_MS = 4000;
const DEFAULT_ACTION_TITLE = "Snap an event to Google Calendar";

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
    console.warn("Snap to Calendar can't run on this page:", error.message);
    await showUnsupportedPage(tab.id);
  }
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
      return startSnap(tab, { mode: MODE.HIGHLIGHT, selectionText: info.selectionText ?? "" });
    case MENU.SCREENSHOT:
      return startSnap(tab, { mode: MODE.SCREENSHOT });
    case MENU.DASHBOARD:
      return openDashboard();
    default:
      return undefined;
  }
});

chrome.action.onClicked.addListener((tab) => startSnap(tab, { mode: MODE.SCREENSHOT }));

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== COMMAND_START_SNAP) return;
  const targetTab = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  await startSnap(targetTab, { mode: MODE.SCREENSHOT });
});

// ---------- Messages from the content script ----------

/**
 * @param {{ url: string, event?: object, source?: string }} message
 * @param {chrome.runtime.MessageSender} sender
 */
async function handleOpenCalendar(message, sender) {
  // Never open arbitrary URLs on a page's behalf; only Calendar's create page.
  if (!calendarUrl.isCalendarUrl(message.url)) throw new Error("Blocked an unexpected link.");

  const openerIndex = sender.tab?.index;
  await chrome.tabs.create({ url: message.url, index: openerIndex === undefined ? undefined : openerIndex + 1 });

  // Logging must never stop the user's event from opening, so failures are only reported.
  if (message.event) {
    try {
      await store.addRecord(
        analytics.createRecord(message.event, { source: message.source, pageUrl: sender.tab?.url ?? sender.url })
      );
    } catch (error) {
      console.warn("Couldn't save analytics record:", error);
    }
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
