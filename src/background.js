/**
 * Service worker: starts a snap from the shortcut or toolbar icon, and opens
 * Calendar links on behalf of the content script.
 */
importScripts("lib/calendar-url.js");

// Order matters: libraries first, the entry point (main.js) last.
const CONTENT_SCRIPTS = [
  "src/lib/date-parser.js",
  "src/lib/event-parser.js",
  "src/lib/calendar-url.js",
  "src/content/text-extractor.js",
  "src/content/selection-overlay.js",
  "src/content/event-panel.js",
  "src/content/main.js",
];

const COMMAND_START_SNAP = "start-snap";
const ERROR_BADGE_DURATION_MS = 4000;
const DEFAULT_ACTION_TITLE = "Snap an event to Google Calendar";

/**
 * Briefly flags the toolbar icon when the page can't be snapped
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

/** @param {chrome.tabs.Tab | undefined} tab */
async function startSnap(tab) {
  if (tab?.id === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_SCRIPTS });
  } catch (error) {
    console.warn("Snap to Calendar can't run on this page:", error.message);
    await showUnsupportedPage(tab.id);
  }
}

chrome.action.onClicked.addListener(startSnap);

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== COMMAND_START_SNAP) return;
  const targetTab = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  await startSnap(targetTab);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "OPEN_CALENDAR") return false;

  // Never open arbitrary URLs on a page's behalf; only Calendar's create page.
  if (!globalThis.SnapCal.calendarUrl.isCalendarUrl(message.url)) {
    sendResponse({ ok: false, error: "Blocked an unexpected link." });
    return false;
  }

  const openerIndex = sender.tab?.index;
  chrome.tabs
    .create({ url: message.url, index: openerIndex === undefined ? undefined : openerIndex + 1 })
    .then(() => sendResponse({ ok: true }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true; // keep the message channel open for the async response
});
