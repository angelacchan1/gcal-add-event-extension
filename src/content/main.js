/**
 * Content-script entry point. Runs one of two flows, chosen by background.js:
 *
 *  screenshot: drag a box → capture image + read text in it → event card
 *  highlight:  use the highlighted text → event card
 *
 * Each module only does its own job; this file wires them together.
 */
(function (global) {
  "use strict";

  const SnapCal = global.SnapCal;
  const { selectionOverlay, textExtractor, screenshot, eventParser, categories, calendarUrl, eventPanel } = SnapCal;

  // The shortcut can fire while a snap is already on screen; ignore repeats.
  if (SnapCal.isRunning) return;
  SnapCal.isRunning = true;

  const request = SnapCal.pendingRequest ?? { mode: "screenshot" };
  delete SnapCal.pendingRequest;

  /**
   * Asks the background worker to open the link and log the event. Going
   * through the extension (instead of window.open) avoids popup blockers.
   * @param {object} event
   * @param {string} source
   */
  async function sendToCalendar(event, source) {
    const url = calendarUrl.buildCalendarUrl(event);
    const response = await chrome.runtime.sendMessage({ type: "OPEN_CALENDAR", url, event, source });
    if (!response?.ok) throw new Error(response?.error ?? "Couldn't open Google Calendar. Try again.");
  }

  /** @param {string} text */
  function draftFrom(text) {
    const draft = eventParser.parseEvent(text);
    return { ...draft, category: categories.suggestCategory(draft) };
  }

  /**
   * Highlight flow (basic version).
   * Prefers the live selection because it keeps line breaks; Chrome's menu text
   * collapses them. TODO: selections inside iframes and multi-event selections.
   */
  async function runHighlightFlow() {
    const liveSelection = window.getSelection()?.toString().trim() ?? "";
    const text = liveSelection || request.selectionText?.trim() || "";

    await eventPanel.openEventPanel(draftFrom(text), {
      source: "highlight",
      foundText: text.length > 0,
      onSubmit: (event) => sendToCalendar(event, "highlight"),
    });
  }

  async function runScreenshotFlow() {
    const box = await selectionOverlay.selectRegion();
    if (!box) return;

    let capturedText = "";
    try {
      capturedText = textExtractor.extractTextInBox(box);
    } catch (error) {
      console.warn("[Snap to Calendar] Couldn't read text from the selection:", error);
    }

    // Capture before the card opens so the card itself can't appear in the shot.
    // The image is a preview; failing to capture shouldn't block the event.
    const imageDataUrl = await screenshot.captureRegion(box).catch((error) => {
      console.warn("[Snap to Calendar] Screenshot failed:", error);
      return null;
    });

    await eventPanel.openEventPanel(draftFrom(capturedText), {
      source: "screenshot",
      foundText: capturedText.length > 0,
      imageDataUrl,
      onSubmit: (event) => sendToCalendar(event, "screenshot"),
    });
  }

  const flow = request.mode === "highlight" ? runHighlightFlow : runScreenshotFlow;

  flow()
    .catch((error) => console.error("[Snap to Calendar]", error))
    .finally(() => {
      SnapCal.isRunning = false;
    });
})(globalThis);
