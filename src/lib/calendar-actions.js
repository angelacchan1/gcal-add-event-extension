/**
 * The steps every capture shares, used by the page scripts (highlight,
 * screenshot, image) and the "Add from an image or text" page:
 * suggest categories, check for duplicates, and open Google Calendar.
 *
 * Talks to the background worker, which keeps the stored data; pages never
 * read analytics or learned categories themselves.
 */
(function (global) {
  "use strict";

  const { categories, calendarUrl, settings } = global.SnapCal;

  /**
   * Suggests a category for each draft: the user's learned choice first, then
   * the built-in rules. Learned suggestions are marked so the card can say so.
   *
   * @param {EventDraft[]} drafts
   * @returns {Promise<Array<EventDraft & { category: string, suggestedCategory: string, categoryLearned: boolean }>>}
   */
  async function withCategories(drafts) {
    let learned = [];
    try {
      const response = await chrome.runtime.sendMessage({
        type: "SUGGEST_CATEGORIES",
        titles: drafts.map((draft) => draft.title),
      });
      if (response?.ok) learned = response.categories;
    } catch {
      // Without learned categories the built-in rules still apply.
    }
    return drafts.map((draft, index) => {
      const learnedId = categories.isValidCategory(learned[index]) ? learned[index] : null;
      const id = learnedId ?? categories.suggestCategory(draft);
      return { ...draft, category: id, suggestedCategory: id, categoryLearned: Boolean(learnedId) };
    });
  }

  /**
   * When the same event (title and date) was added before.
   * @param {{ title: string, date: string }} event
   * @returns {Promise<{ addedOn: string } | null>}
   */
  async function findEarlierCopy(event) {
    if (!event.title?.trim() || !event.date) return null;
    try {
      const response = await chrome.runtime.sendMessage({
        type: "CHECK_DUPLICATE",
        title: event.title,
        date: event.date,
      });
      return response?.ok && response.addedOn ? { addedOn: response.addedOn } : null;
    } catch {
      return null;
    }
  }

  /**
   * Opens each event in Google Calendar through the background worker (which
   * avoids popup blockers) and logs it.
   *
   * @param {object[]} events
   * @param {"highlight"|"screenshot"|"image"|"text"} source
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
        suggestedCategory: /** @type {any} */ (event).suggestedCategory,
      });
      if (!response?.ok) throw new Error(response?.error ?? "Couldn't open Google Calendar. Try again.");
    }
  }

  /** @returns {Promise<"system"|"light"|"dark">} */
  async function loadTheme() {
    try {
      return (await settings.createSettingsStore(chrome.storage.local).get()).theme;
    } catch {
      return "system";
    }
  }

  /**
   * Reads the text in an image with the bundled OCR engine (on this computer).
   * @param {string} imageDataUrl
   * @param {number} minConfidence 0–100; below it the result is mostly noise
   * @returns {Promise<string>} "" when nothing legible was found
   */
  async function readTextInImage(imageDataUrl, minConfidence = 35) {
    const response = await chrome.runtime.sendMessage({ type: "OCR_IMAGE", dataUrl: imageDataUrl });
    if (!response?.ok) throw new Error(response?.error ?? "OCR failed.");
    return response.confidence >= minConfidence ? String(response.text ?? "").trim() : "";
  }

  (global.SnapCal ??= {}).calendarActions = {
    withCategories,
    findEarlierCopy,
    sendToCalendar,
    loadTheme,
    readTextInImage,
  };
})(globalThis);
