/**
 * Content-script entry point. Runs the snap flow once per invocation:
 * select a region → read its text → parse → edit in panel → open Calendar.
 *
 * Each module above it only does its own job; this file wires them together.
 */
(function (global) {
  "use strict";

  const { selectionOverlay, textExtractor, eventParser, calendarUrl, eventPanel } = global.SnapCal;

  // The shortcut can fire while a snap is already on screen; ignore repeats.
  if (global.SnapCal.isRunning) return;
  global.SnapCal.isRunning = true;

  /**
   * Asks the background worker to open the link in a new tab. Going through
   * the extension (instead of window.open) avoids page popup blockers.
   * @param {string} url
   */
  async function openCalendarTab(url) {
    const response = await chrome.runtime.sendMessage({ type: "OPEN_CALENDAR", url });
    if (!response?.ok) throw new Error(response?.error ?? "Couldn't open Google Calendar. Try again.");
  }

  async function runSnapFlow() {
    const selection = await selectionOverlay.selectRegion();
    if (!selection) return;

    let capturedText = "";
    try {
      capturedText = textExtractor.extractTextInBox(selection);
    } catch (error) {
      console.warn("[Snap to Calendar] Couldn't read text from the selection:", error);
    }

    await eventPanel.openEventPanel(eventParser.parseEvent(capturedText), {
      foundText: capturedText.length > 0,
      onSubmit: (event) => openCalendarTab(calendarUrl.buildCalendarUrl(event)),
    });
  }

  runSnapFlow()
    .catch((error) => console.error("[Snap to Calendar]", error))
    .finally(() => {
      global.SnapCal.isRunning = false;
    });
})(globalThis);
