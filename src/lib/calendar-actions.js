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

  // After the extension is reloaded or updated, pages opened before can't reach it any more.
  const UPDATED_MESSAGE = "GCal Add Event was just updated. Refresh this page (⌘R or Ctrl+R) and try again.";

  /**
   * Sends a message to the background, turning Chrome's "Extension context
   * invalidated" into something a person can act on.
   * @param {object} message
   */
  async function send(message) {
    if (!chrome.runtime?.id) throw new Error(UPDATED_MESSAGE);
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      if (/context invalidated|receiving end does not exist/i.test(String(error?.message)))
        throw new Error(UPDATED_MESSAGE);
      throw error;
    }
  }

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
      const response = await send({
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
      const response = await send({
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
      const response = await send({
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
    const response = await send({ type: "OCR_IMAGE", dataUrl: imageDataUrl });
    if (!response?.ok) throw new Error(response?.error ?? "OCR failed.");
    return response.confidence >= minConfidence ? String(response.text ?? "").trim() : "";
  }

  /**
   * The bundled fonts, for the overlay and card on web pages.
   * @returns {Promise<Array<{ family: string, unicodeRange: string, data: string }>>}
   */
  async function loadFonts() {
    const response = await send({ type: "GET_FONTS" });
    if (!response?.ok) throw new Error(response?.error ?? "Couldn't load the fonts.");
    return response.fonts;
  }

  async function loadDirectPreferences() {
    const response = await send({ type: "GET_DIRECT_PREFERENCES" });
    return response?.preferences ?? {};
  }
  (global.SnapCal ??= {}).calendarActions = {
    withCategories,
    findEarlierCopy,
    sendToCalendar,
    loadTheme,
    loadDirectPreferences,
    readTextInImage,
    loadFonts,
  };
})(globalThis);
