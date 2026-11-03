/**
 * The steps every capture shares, used by the page scripts (highlight,
 * screenshot, image), the popup, and the "Add from an image or text" page:
 * suggest categories, check for duplicates and conflicts, and add to Google
 * Calendar (with one click when it's connected, otherwise in a filled-in tab),
 * with Undo.
 *
 * Talks to the background worker, which keeps the stored data; pages never
 * read analytics or learned categories themselves.
 */
(function (global) {
  "use strict";

  const { categories, calendarUrl, settings, travel } = global.SnapCal;
  // These failures mean one-click add isn't available right now, so events open in Calendar tabs instead.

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
      const suggested = learnedId ?? categories.suggestCategory(draft);
      const id = ["fitness", "before-lunch"].includes(suggested) ? categories.DEFAULT_CATEGORY_ID : suggested;
      return { ...draft, category: id, suggestedCategory: id, categoryLearned: Boolean(learnedId) };
    });
  }

  /**
   * When the same event (title and date) was added before.
   * @param {{ title: string, date: string, calendarId?: string }} event
   * @returns {Promise<{ addedOn: string } | null>}
   */
  async function findEarlierCopy(event) {
    if (!event.title?.trim() || !event.date) return null;
    try {
      const response = await send({
        type: "CHECK_DUPLICATE",
        title: event.title,
        date: event.date,
        calendarId: event.calendarId,
      });
      return response?.ok && response.addedOn ? { addedOn: response.addedOn } : null;
    } catch {
      return null;
    }
  }

  /**
   * A message's failure as an Error that keeps the background's `code`.
   * @param {any} response
   * @param {string} fallback
   */
  function failure(response, fallback) {
    return Object.assign(new Error(response?.error ?? fallback), { code: response?.code ?? "" });
  }

  /**
   * How events will be added: `connected` is true when one-click add is on and working.
   * @returns {Promise<{ preferences: any, connected: boolean, email?: string, locale?: any, calendars: Array<{ id: string, name: string, color: string, primary: boolean }> }>}
   */
  async function calendarStatus() {
    try {
      const response = await send({ type: "CALENDAR_STATUS" });
      if (response?.ok) return response;
    } catch {
      // Falls through to the filled-in tab.
    }
    return {
      preferences: { addMode: "tab", travel: { autoOn: false, minutes: 15 }, reminders: {} },
      connected: false,
      calendars: [],
    };
  }

  /**
   * Opens each event (and its travel block) in a filled-in Google Calendar tab, through the
   * background worker (which avoids popup blockers), and logs it.
   * @param {object[]} events
   * @param {string} source
   */
  async function openInTabs(events, source) {
    // Build every link first, so one bad event can't leave the others half-added.
    const tabs = events.flatMap((event) => {
      const block =
        /** @type {any} */ (event).travelMinutes > 0
          ? travel.travelEvent(event, /** @type {any} */ (event).travelMinutes)
          : null;
      return [
        { url: calendarUrl.buildCalendarUrl(event), event, kind: "event" },
        ...(block ? [{ url: calendarUrl.buildCalendarUrl(block), event: block, kind: "travel" }] : []),
      ];
    });
    for (const [position, tab] of tabs.entries()) {
      const response = await send({
        type: "OPEN_CALENDAR",
        url: tab.url,
        event: tab.event,
        kind: tab.kind,
        source,
        position,
        // Lets the background learn when the user changes a suggested category.
        suggestedCategory: /** @type {any} */ (tab.event).suggestedCategory,
      });
      if (!response?.ok) throw failure(response, "Couldn't open Google Calendar. Try again.");
    }
  }

  /**
   * Adds events to Google Calendar: with one click when it's connected (falling back to tabs if that
   * stops working), otherwise in filled-in tabs. Each event may carry `travelMinutes`.
   *
   * @param {object[]} events
   * @param {"highlight"|"screenshot"|"image"|"text"|"syllabus"} source
   * @param {{ calendarId?: string, colorId?: string, onProgress?: (progress: any) => void, openOnly?: boolean, saveOnly?: boolean, expectedEmail?: string }} [options] the card's calendar and color picks
   * @returns {Promise<{ mode: "direct"|"tab", created?: Array<{ id: string, calendarId: string, htmlLink: string }>,
   *   recordIds?: string[], events: object[], fallbackReason?: string }>}
   */
  async function sendToCalendar(
    events,
    source,
    { calendarId, colorId, onProgress, openOnly = false, saveOnly = false, expectedEmail = "" } = {}
  ) {
    if (global.SnapCal.eventLinks) events = events.map(global.SnapCal.eventLinks.withMeetingLinks);
    const status = await calendarStatus();
    if (saveOnly && (!status.connected || status.preferences.addMode !== "direct"))
      throw new Error("Calendar is no longer connected for saving. Reconnect in Settings. No Calendar tab was opened.");
    const fallbackReason = "";
    if (!openOnly && status.preferences.addMode === "direct") {
      const jobId = crypto.randomUUID();
      const timer = onProgress
        ? setInterval(
            () =>
              send({ type: "JOB_PROGRESS", id: jobId })
                .then((reply) => {
                  if (reply?.progress) onProgress(reply.progress);
                })
                .catch(() => {}),
            700
          )
        : null;
      let response;
      try {
        response = await send({ type: "ADD_EVENTS", events, source, calendarId, colorId, jobId, expectedEmail });
      } catch (error) {
        throw Object.assign(new Error("Save confirmation was interrupted. Check Saved work before retrying."), {
          jobId,
          code: "interrupted",
          cause: error,
        });
      } finally {
        clearInterval(timer);
      }
      if (response?.ok) return { mode: "direct", created: response.created, recordIds: response.recordIds, events };
      throw Object.assign(failure(response, "Couldn't save to Google Calendar. Check Saved work before retrying."), {
        jobId,
      });
    }
    if (events.some((event) => /** @type {any} */ (event).recurrenceRules?.length))
      throw new Error(
        "Connect Google Calendar to save imported recurrence rules, or export .ics and import the file in Calendar. A filled-in tab cannot preserve these exceptions."
      );
    await openInTabs(events, source);
    return { mode: "tab", events, fallbackReason };
  }

  /**
   * Undoes a one-click add: deletes the events from Google Calendar and forgets them.
   * @param {{ created?: object[], recordIds?: string[], events?: object[] }} result what sendToCalendar returned
   */
  async function undoAdd(result) {
    const response = await send({
      type: "UNDO_ADD",
      created: result.created ?? [],
      recordIds: result.recordIds ?? [],
      events: (result.events ?? []).map((event) => ({
        title: /** @type {any} */ (event).title,
        date: /** @type {any} */ (event).date,
      })),
    });
    if (!response?.ok) throw failure(response, "Couldn't undo. Delete the event in Google Calendar.");
  }

  /**
   * Tells the anonymous usage count a feature was used (only its name, like "share"). Never fails.
   * @param {"share"|"syllabus"} feature
   */
  function reportFeature(feature) {
    send({ type: "REPORT_FEATURE", feature }).catch(() => {});
  }

  /**
   * "You have Chem lab then" when one-click add is on; "" otherwise or if the check fails.
   * @param {object} event
   * @param {string} [calendarId]
   */
  async function findConflicts(event, calendarId) {
    try {
      const response = await send({ type: "CALENDAR_CONFLICTS", event, calendarId });
      return response?.ok ? String(response.message ?? "") : "";
    } catch {
      return "";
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
   * Reads an image with the bundled OCR engine (on this computer): its text, and its headline
   * (the biggest words, src/lib/ocr-headline.js), both "" when nothing legible was found.
   * @param {string} imageDataUrl
   * @param {number} minConfidence 0–100; below it the result is mostly noise
   * @returns {Promise<{ text: string, headline: string }>}
   */
  async function readImage(imageDataUrl, minConfidence = 35) {
    const response = await send({ type: "OCR_IMAGE", dataUrl: imageDataUrl });
    if (!response?.ok) throw new Error(response?.error ?? "OCR failed.");
    if (response.confidence < minConfidence) return { text: "", headline: "" };
    return { text: String(response.text ?? "").trim(), headline: String(response.headline ?? "").trim() };
  }

  /**
   * Reads the text in an image with the bundled OCR engine (on this computer).
   * @param {string} imageDataUrl
   * @param {number} minConfidence 0–100; below it the result is mostly noise
   * @returns {Promise<string>} "" when nothing legible was found
   */
  async function readTextInImage(imageDataUrl, minConfidence = 35) {
    return (await readImage(imageDataUrl, minConfidence)).text;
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
  const pendingExtractions = new Map();
  let extractionIndicator = null;
  function showExtractionIndicator() {
    if (extractionIndicator || typeof document === "undefined") return;
    if (global.SnapCal.progress) {
      extractionIndicator = global.SnapCal.progress.showProgress("Extracting details with Gemini…", {
        loading: true,
        prominent: true,
      });
      return;
    }
    const host = document.createElement("div");
    host.id = "gcal-ai-loading";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `:host{all:initial} .status{position:fixed;top:clamp(80px,16vh,160px);left:50%;transform:translateX(-50%);z-index:2147483647;box-sizing:border-box;width:min(480px,calc(100vw - 32px));min-height:88px;display:flex;align-items:center;gap:18px;padding:22px 26px;border:2px solid #4285f4;border-radius:22px;box-shadow:0 12px 40px #0003;background:light-dark(#fff,#202124);color:light-dark(#202124,#e8eaed);color-scheme:light dark;font:650 20px/1.4 "GCal Add Event Sans",sans-serif;pointer-events:none}.spinner{width:28px;height:28px;flex:none;border:3px solid #4285f440;border-top-color:#4285f4;border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.spinner{animation:none}}`;
    const status = document.createElement("div");
    status.className = "status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    status.append(spinner, document.createTextNode("Extracting details with Gemini…"));
    root.append(style, status);
    document.documentElement.append(host);
    extractionIndicator = { close: () => host.remove() };
  }
  async function parseText(text, { single = false } = {}) {
    if (typeof text !== "string" || !text.trim() || text.length > 20000)
      throw new Error(
        "Choose between 1 and 20,000 characters for Gemini. Shorten the selection or split the document."
      );
    const source = text.trim();
    let pending = pendingExtractions.get(source);
    if (!pending) {
      if (pendingExtractions.size >= 5) throw new Error("Extraction is busy. Wait for a current request to finish.");
      showExtractionIndicator();
      pending = send({ type: "AI_EXTRACT", text: source, consent: true }).finally(() => {
        pendingExtractions.delete(source);
        if (!pendingExtractions.size) {
          extractionIndicator?.close();
          extractionIndicator = null;
        }
      });
      pendingExtractions.set(source, pending);
    }
    const response = await pending;
    if (!response?.ok) throw failure(response, "Gemini could not extract this event. Nothing was saved.");
    const plan = response.plan;
    if (!plan || !Array.isArray(plan.events) || !Array.isArray(plan.questions))
      throw new Error("Gemini returned an invalid proposal. Nothing was saved.");
    if (plan.questions.length) throw new Error(`Gemini needs clarification: ${plan.questions.join(" ")}`);
    if (!plan.events.length)
      throw new Error("Gemini could not find an event. Include its title and date, then try again.");
    if (plan.events.some((event) => !calendarUrl.canOpenDirectly(event)))
      throw new Error("Gemini could not confirm every event's title and date. Clarify the source and try again.");
    if (single && plan.events.length !== 1)
      throw new Error("The source contains multiple events. Select one event and try again.");
    return plan.events.map((event) => ({
      ...event,
      aiExtracted: true,
      endTimeUnknown: event.endTimeUnknown === true || (!event.allDay && !event.endTime),
      checks: (event.checks || []).filter((check) => !/^AI suggestion:/i.test(check.message || "")),
    }));
  }

  const saveDraft = (id, events, source) => send({ type: "DRAFT_SAVE", id, events, source });
  const completeDraft = (id) => send({ type: "DRAFT_COMPLETE", id });
  (global.SnapCal ??= {}).calendarActions = {
    withCategories,
    findEarlierCopy,
    calendarStatus,
    sendToCalendar,
    undoAdd,
    findConflicts,
    reportFeature,
    loadTheme,
    loadDirectPreferences,
    readImage,
    readTextInImage,
    loadFonts,
    parseText,
    saveDraft,
    completeDraft,
  };
})(globalThis);
