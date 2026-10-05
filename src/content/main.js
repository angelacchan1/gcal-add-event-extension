/**
 * Content-script entry point. Runs one of two flows, chosen by background.js:
 *
 *  screenshot: drag a box → read the page text in it (and the text inside
 *              pictures, with OCR) + capture an image → event card
 *  highlight:  use the highlighted text → event card
 *  auto:       highlight when text is highlighted, screenshot otherwise
 *
 * Each module only does its own job; this file wires them together.
 */
(function (global) {
  "use strict";

  const SnapCal = global.SnapCal;
  const { selectionOverlay, textExtractor, screenshot, progress, eventParser, categories, calendarUrl, settings } =
    SnapCal;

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

  /** @returns {Promise<"system"|"light"|"dark">} */
  async function loadTheme() {
    try {
      return (await settingsStore.get()).theme;
    } catch {
      return "system";
    }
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
      });
      if (!response?.ok) throw new Error(response?.error ?? "Couldn't open Google Calendar. Try again.");
    }
  }

  /** @param {import("../lib/event-parser.js").EventDraft} draft */
  const withCategory = (draft) => ({ ...draft, category: categories.suggestCategory(draft) });

  /**
   * @param {string} text
   * @param {{ source: "screenshot"|"highlight", imageDataUrl?: string|null, readFromImage?: boolean }} options
   */
  async function openCard(text, { source, imageDataUrl = null, readFromImage = false }) {
    const drafts = eventParser.parseEvents(text).map(withCategory);
    await SnapCal.eventPanel.openEventPanel(drafts, {
      source,
      foundText: text.length > 0,
      readFromImage,
      imageDataUrl,
      combinedDraft: drafts.length > 1 ? withCategory(eventParser.parseEvent(text)) : null,
      theme: await loadTheme(),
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
    await openCard(text, { source: "highlight" });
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
