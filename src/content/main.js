/**
 * Content-script entry point. Runs one of two flows, chosen by background.js:
 *
 *  screenshot: click an event or drag a box → read the page text in it (and
 *              the text inside pictures, with OCR) + capture an image → event card
 *  highlight:  use the highlighted text → event card
 *  auto:       highlight when text is highlighted, screenshot otherwise
 *
 * Either way, the page's own event data (schema.org) fills in exact details
 * when it describes the captured event, categories follow what the user has
 * taught, and the card warns about events already added.
 *
 * Each module only does its own job; this file wires them together.
 */
(function (global) {
  "use strict";

  const SnapCal = global.SnapCal;
  const {
    selectionOverlay,
    textExtractor,
    screenshot,
    progress,
    eventParser,
    calendarUrl,
    settings,
    categoryMemory,
    pageEvents,
    structuredData,
    analyticsStore,
  } = SnapCal;

  // When at least this share of the box is pictures (a flyer), read the pictures with OCR.
  const PICTURE_COVERAGE_FOR_OCR = 0.4;
  // Below this OCR confidence (0–100) the result is mostly noise, so it isn't used.
  const MIN_OCR_CONFIDENCE = 35;
  const LOG_PREFIX = "[GCal Add Event]";

  // The shortcut can fire while a snap is already on screen; ignore repeats.
  if (SnapCal.isRunning) return;
  SnapCal.isRunning = true;

  const request = SnapCal.pendingRequest ?? { mode: "screenshot" };
  delete SnapCal.pendingRequest;

  const settingsStore = settings.createSettingsStore(chrome.storage.local);
  const memoryStore = categoryMemory.createCategoryMemoryStore(chrome.storage.local);
  const recordStore = analyticsStore.createAnalyticsStore(chrome.storage.local);

  /**
   * Reads saved preferences and history. Each falls back to a default on its
   * own, so a storage problem never stops the card from opening.
   */
  async function loadContext() {
    const [theme, memory, records] = await Promise.all([
      settingsStore.get().then(
        (value) => value.theme,
        () => "system"
      ),
      memoryStore.get().catch(() => undefined),
      recordStore.getRecords().catch(() => []),
    ]);
    return { theme, memory, records };
  }

  /**
   * Asks the background worker to open each event and log it. Going through
   * the extension (instead of window.open) avoids popup blockers.
   * @param {object[]} events
   * @param {string} source
   */
  async function sendToCalendar(events, source) {
    // Build every link first, so one bad event can't leave the others half-added.
    const urls = events.map((event) => calendarUrl.buildCalendarUrl(event));
    for (const [position, event] of events.entries()) {
      const response = await chrome.runtime.sendMessage({
        type: "OPEN_CALENDAR",
        url: urls[position],
        event,
        source,
        position,
        // Lets the background learn when the user changes a suggested category.
        suggestedCategory: event.suggestedCategory,
      });
      if (!response?.ok) throw new Error(response?.error ?? "Couldn't open Google Calendar. Try again.");
    }
  }

  /**
   * Reads the page's own event data. Microdata items inside the box (for a
   * screenshot) are known to be the captured events even before matching names.
   * @param {import("../lib/selection-geometry.js").Box|null} box
   */
  function readPageEvents(box) {
    try {
      const { jsonLd, microdata } = pageEvents.collectPageEvents(document);
      const all = [];
      const inBox = [];
      for (const item of microdata) {
        const [draft] = structuredData.eventsFromStructuredData({ microdata: [item.data] });
        if (!draft) continue;
        all.push(draft);
        const rect = item.element.getBoundingClientRect();
        if (box && rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top) {
          inBox.push(draft);
        }
      }
      all.push(...structuredData.eventsFromStructuredData({ jsonLd }));
      return { all, inBox };
    } catch (error) {
      console.warn(LOG_PREFIX, "Couldn't read the page's event data:", error);
      return { all: [], inBox: [] };
    }
  }

  /**
   * @param {object} draft
   * @param {import("../lib/category-memory.js").CategoryMemory|undefined} memory
   */
  function withCategory(draft, memory) {
    const { id, learned } = categoryMemory.suggest(draft, memory);
    return { ...draft, category: id, suggestedCategory: id, categoryLearned: learned };
  }

  /**
   * @param {string} text
   * @param {{ source: "screenshot"|"highlight", imageDataUrl?: string|null, readFromImage?: boolean, box?: object|null }} options
   */
  async function openCard(text, { source, imageDataUrl = null, readFromImage = false, box = null }) {
    const context = await loadContext();
    const page = readPageEvents(box);
    const { drafts: found, usedPageData } = structuredData.applyPageEvents(eventParser.parseEvents(text), page.all, {
      capturedText: text,
      inBox: page.inBox,
    });
    const drafts = found.map((draft) => withCategory(draft, context.memory));
    const combined =
      drafts.length > 1 && !usedPageData ? withCategory(eventParser.parseEvent(text), context.memory) : null;

    await SnapCal.eventPanel.openEventPanel(drafts, {
      source,
      foundText: text.length > 0 || usedPageData,
      readFromImage,
      imageDataUrl,
      combinedDraft: combined,
      theme: context.theme,
      records: context.records,
      onSubmit: (events) => sendToCalendar(events, source),
    });
  }

  const liveSelectionText = () => window.getSelection()?.toString().trim() ?? "";

  /**
   * Runs a step whose failure shouldn't stop the snap.
   * @template T
   * @param {() => T} step
   * @param {T} fallback
   * @param {string} description
   * @returns {T}
   */
  function attempt(step, fallback, description) {
    try {
      return step();
    } catch (error) {
      console.warn(LOG_PREFIX, `Couldn't ${description}:`, error);
      return fallback;
    }
  }

  /**
   * Reads the text inside a picture with the bundled OCR engine (on this computer).
   * @param {string} imageDataUrl
   * @returns {Promise<string>} "" when nothing legible was found
   */
  async function readTextInImage(imageDataUrl) {
    const response = await chrome.runtime.sendMessage({ type: "OCR_IMAGE", dataUrl: imageDataUrl });
    if (!response?.ok) throw new Error(response?.error ?? "OCR failed.");
    return response.confidence >= MIN_OCR_CONFIDENCE ? response.text.trim() : "";
  }

  /**
   * Highlight flow. Prefers the live selection because it keeps line breaks;
   * Chrome's menu text collapses them. Text highlighted inside a frame is
   * read by the background and arrives with the request.
   */
  async function runHighlightFlow() {
    const text = (request.fromFrame ? "" : liveSelectionText()) || request.selectionText?.trim() || "";
    await openCard(text, { source: "highlight", box: request.fromFrame ? null : selectionBox() });
  }

  /** Where the highlighted text is on screen, so page event data there can be matched by position. */
  function selectionBox() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    return rect.width > 0 || rect.height > 0
      ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
      : null;
  }

  async function runScreenshotFlow() {
    const box = await selectionOverlay.selectRegion();
    if (!box) return;

    const pageText = attempt(() => textExtractor.extractTextInBox(box), "", "read text from the selection");
    const coverage = attempt(() => textExtractor.pictureCoverage(box), 0, "measure pictures in the selection");

    // Capture before the card opens so the card itself can't appear in the shot.
    // The capture is for the preview and OCR; failing to capture shouldn't block the event.
    const images = await screenshot.captureRegion(box).catch((error) => {
      console.warn(LOG_PREFIX, "Screenshot failed:", error);
      return null;
    });

    let imageText = "";
    if (images && (!pageText || coverage >= PICTURE_COVERAGE_FOR_OCR)) {
      imageText = await progress
        .withProgress("Reading the text in the image…", () => readTextInImage(images.ocr))
        .catch((error) => {
          console.warn(LOG_PREFIX, "OCR failed:", error);
          return "";
        });
    }

    // A flyer's own words come first; the page's text (captions, alt text) fills in the rest.
    const text = [imageText, pageText].filter(Boolean).join("\n");
    await openCard(text, {
      source: "screenshot",
      imageDataUrl: images?.preview ?? null,
      readFromImage: Boolean(imageText),
      box,
    });
  }

  const mode = request.mode === "auto" ? (liveSelectionText() ? "highlight" : "screenshot") : request.mode;
  const flow = mode === "highlight" ? runHighlightFlow : runScreenshotFlow;

  flow()
    .catch((error) => console.error(LOG_PREFIX, error))
    .finally(() => {
      SnapCal.isRunning = false;
    });
})(globalThis);
