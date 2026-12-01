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
      const previouslyOpened = /** @type {any} */ (event).openedCalendarUrl;
      const block =
        /** @type {any} */ (event).travelMinutes > 0
          ? travel.travelEvent(event, /** @type {any} */ (event).travelMinutes)
          : null;
      return [
        ...(previouslyOpened === calendarUrl.buildCalendarUrl(event)
          ? []
          : [{ url: calendarUrl.buildCalendarUrl(event), event, owner: event, kind: "event" }]),
        ...(block ? [{ url: calendarUrl.buildCalendarUrl(block), event: block, owner: event, kind: "travel" }] : []),
      ];
    });
    for (const [position, tab] of tabs.entries()) {
      try {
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
      } catch (error) {
        throw Object.assign(error, {
          openedEvents: events.filter((event) =>
            tabs.every((entry, index) => entry.owner !== event || index < position)
          ),
          pendingEvents: events
            .filter((event) => tabs.some((entry, index) => entry.owner === event && index >= position))
            .map((event) => ({
              ...event,
              ...(tabs.some((entry, index) => entry.event === event && entry.kind === "event" && index < position)
                ? { openedCalendarUrl: calendarUrl.buildCalendarUrl(event) }
                : {}),
            })),
        });
      }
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
        throw Object.assign(new Error("Save confirmation was interrupted. Check Drafts & History before retrying."), {
          jobId,
          code: "interrupted",
          cause: error,
        });
      } finally {
        clearInterval(timer);
      }
      if (response?.ok) return { mode: "direct", created: response.created, recordIds: response.recordIds, events };
      throw Object.assign(
        failure(response, "Couldn't save to Google Calendar. Check Drafts & History before retrying."),
        {
          jobId,
        }
      );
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

  const pendingExtractions = new Map();
  let extractionIndicator = null;
  function showExtractionIndicator() {
    if (extractionIndicator || typeof document === "undefined") return;
    if (global.SnapCal.progress) {
      extractionIndicator = global.SnapCal.progress.showProgress("Extracting details…", {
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
    status.append(spinner, document.createTextNode("Extracting details…"));
    root.append(style, status);
    document.documentElement.append(host);
    extractionIndicator = {
      close: () => host.remove(),
      update: (message) => {
        status.lastChild.textContent = message;
      },
    };
  }
  // Match the extraction schema and the existing batch-save/recovery capacity.
  const GEMINI_MAX_EVENTS = 150;
  /** Encode selected media only; never fetch remote files on the server. */
  function mediaFromDataUrl(url) {
    const match = /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url || "");
    if (!match || match[2].length > 8000000 || match[2].length % 4)
      throw new Error("Choose a PNG, JPEG, WebP or PDF smaller than 6 MB.");
    return { mimeType: match[1], data: match[2] };
  }
  async function mediaFromFile(file) {
    if (file.size > 6000000) throw new Error("Choose a file smaller than 6 MB. Split large PDFs before importing.");
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read this file. Choose it again."));
      reader.readAsDataURL(file);
    });
    // Some operating systems omit the PDF MIME type.
    return mediaFromDataUrl(
      String(url).replace(
        /^data:(?:|application\/octet-stream);base64,/,
        /\.pdf$/i.test(file.name || "") ? "data:application/pdf;base64," : "$&"
      )
    );
  }
  /** @param {string} text @param {{ media?: { mimeType: string, data: string } }} [options] */
  async function extractWithGemini(text, { media } = {}) {
    const source = String(text ?? "").trim();
    if ((!source && !media) || source.length > 100000)
      throw new Error("Add text or attach an image/PDF. Maximum 100,000 text characters.");
    const key = JSON.stringify([source, media || null]);
    let pending = pendingExtractions.get(key);
    if (!pending) {
      if (pendingExtractions.size >= 5) throw new Error("Gemini is busy. Wait for the current extraction and retry.");
      showExtractionIndicator();
      const requestId = global.crypto?.randomUUID?.() || String(Date.now());
      const progress = (message) => {
        if (message.type === "AI_EXTRACTION_PROGRESS" && message.requestId === requestId && message.total > 1)
          extractionIndicator?.update?.(`Extracting details… ${message.completed} of ${message.total} sections`);
      };
      chrome.runtime.onMessage?.addListener(progress);
      pending = send({
        type: "AI_EXTRACT",
        requestId,
        text: source,
        ...(media ? { media } : {}),
        consent: true,
      }).finally(() => {
        chrome.runtime.onMessage?.removeListener(progress);
        pendingExtractions.delete(key);
        if (!pendingExtractions.size) {
          extractionIndicator?.close();
          extractionIndicator = null;
        }
      });
      pendingExtractions.set(key, pending);
    }
    const response = await pending;
    if (!response?.ok) throw failure(response, "Gemini could not read this source. Retry extraction.");
    const plan = response.plan;
    if (
      !plan ||
      !Array.isArray(plan.events) ||
      !Array.isArray(plan.questions) ||
      plan.events.length > GEMINI_MAX_EVENTS
    )
      throw new Error("Gemini returned an invalid response. Retry extraction.");
    if (plan.questions.some((question) => typeof question !== "string"))
      throw new Error("Gemini returned an invalid response. Retry extraction.");
    if (plan.questions.length && !plan.events.length)
      throw new Error(`More details needed: ${plan.questions.join(" ")}`);
    const notice = plan.questions.length
      ? `Other activities need details and aren't included: ${plan.questions.join(" ")}`
      : "";
    if (!plan.events.length)
      throw new Error("Gemini found no events. Include the event title and date, or try a clearer crop.");
    if (plan.events.some((event) => !calendarUrl.canOpenDirectly(event)))
      throw new Error("Gemini could not confirm every title and date. Clarify the source and retry.");
    return {
      events: plan.events.map((event) =>
        calendarUrl.withDefaultEnd({
          ...event,
          aiExtracted: true,
          checks: [
            ...(event.checks || []).filter((check) => !/^AI suggestion:/i.test(check.message || "")),
            ...(notice ? [{ field: "source", message: notice }] : []),
          ],
        })
      ),
      notice,
    };
  }

  /** Read source facts and visibly label the product default for any missing end time. */
  async function readWithGemini(text, options = {}) {
    return extractWithGemini(text, options);
  }

  /** Whether Gemini reads captures for the signed-in account (the server decides; asked every few minutes). */
  async function geminiAvailable() {
    const response = await send({ type: "AI_AVAILABLE" }).catch(() => null);
    return response?.ok === true && response.available === true;
  }

  /** A length as the card says it: "1 hour", "2 hours", "45 minutes". */
  const durationLabel = (minutes) =>
    minutes % 60 ? `${minutes} minutes` : `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}`;

  /**
   * The built-in reader's events, in the date order chosen in Settings. An end it assumed is marked
   * `durationAssumed`, which the on-device AI's vote relies on (src/lib/reader-vote.js).
   * @param {string} text
   * @param {any} locale the saved locale settings
   */
  function readBuiltIn(text, locale) {
    const prefs = global.SnapCal.localePreferences;
    const parser = global.SnapCal.eventParser;
    const order = locale?.dateOrder || "auto";
    return prefs
      ? global.SnapCal.dateParser.withDateOrder(order, () => parser.parseEvents(prefs.normalizeDates(text, order)))
      : parser.parseEvents(text);
  }

  /**
   * The built-in reader's events for the card: an assumed end set to the default length (Settings →
   * Default duration), and said so.
   * @param {any[]} found
   * @param {any} locale
   */
  function withDefaultLength(found, locale) {
    const prefs = global.SnapCal.localePreferences;
    const minutes = prefs ? prefs.sanitize(locale).duration : 60;
    const note = { field: "endTime", message: `No end time was given, so it's set to ${durationLabel(minutes)}.` };
    const flagged = found.map((draft) =>
      draft.durationAssumed === true ? { ...draft, checks: [...(draft.checks ?? []), note] } : draft
    );
    return prefs ? prefs.apply(flagged, locale) : flagged;
  }

  /** The progress pill for a capture read with the on-device AI, with Skip on web pages. */
  function localProgress(onSkip) {
    if (global.SnapCal.progress) {
      return global.SnapCal.progress.showProgress("Reading on this computer…", {
        loading: true,
        prominent: true,
        action: { label: "Skip", run: onSkip },
      });
    }
    showExtractionIndicator();
    const indicator = extractionIndicator;
    extractionIndicator?.update?.("Reading on this computer…");
    return {
      update: (message) => indicator?.update?.(message),
      close: () => {
        indicator?.close();
        if (extractionIndicator === indicator) extractionIndicator = null;
      },
    };
  }

  /**
   * Reads text with the on-device AI (Settings → On-device AI), when it's turned on and downloaded.
   * @param {string} text
   * @returns {Promise<{ plans?: Array<{ events?: any[], questions?: string[], error?: string }>, error?: string, skipped?: boolean } | null>}
   *   null when it's off, or not downloaded yet
   */
  async function readWithLocalAi(text) {
    const prepared = await send({ type: "LOCAL_AI_PREPARE" }).catch(() => null);
    if (!prepared?.ok || prepared.mode === "off") return null;
    const requestId = global.crypto?.randomUUID?.() || String(Date.now());
    let skip;
    const skipped = new Promise((resolve) => {
      skip = () => resolve({ skipped: true });
    });
    const indicator = localProgress(() => {
      chrome.runtime.sendMessage({ target: "offscreen", type: "LOCAL_AI_CANCEL", requestId }).catch(() => {});
      skip();
    });
    const twoModels = prepared.mode === "maximum";
    const listener = (message) => {
      if (message?.type !== "LOCAL_AI_PROGRESS" || message.requestId !== requestId) return;
      indicator.update(
        message.stage === "loading"
          ? `Starting the on-device AI… ${message.percent}%`
          : twoModels && message.percent > 0
            ? "Checking with the second model…"
            : "Reading on this computer…"
      );
    };
    chrome.runtime.onMessage?.addListener(listener);
    try {
      // Straight to the hidden page: reading can take longer than the background worker may wait.
      const reading = chrome.runtime
        .sendMessage({
          target: "offscreen",
          type: "LOCAL_AI_EXTRACT",
          requestId,
          route: prepared.route,
          text,
          input: prepared.input,
          mode: prepared.mode,
        })
        .then((response) =>
          response?.ok
            ? { plans: response.plans, notReady: response.notReady === true }
            : { error: response?.error || "No answer." }
        )
        .catch((error) => ({ error: error.message }));
      const result = await Promise.race([reading, skipped]);
      return "notReady" in result && result.notReady ? null : result;
    } finally {
      chrome.runtime.onMessage?.removeListener(listener);
      indicator.close();
    }
  }

  /**
   * Reads on this computer: the built-in reader, checked against the on-device AI when it's turned on
   * (src/lib/reader-vote.js). A selected image is read with OCR first.
   * @param {string} text
   * @param {{ media?: { mimeType: string, data: string } }} [options]
   * @returns {Promise<{ events: any[], notice: string }>}
   */
  async function readOnThisComputer(text, { media } = {}) {
    let source = String(text ?? "");
    if (media) {
      if (!media.mimeType.startsWith("image/"))
        throw new Error("PDFs are read with Gemini. Copy the PDF's text and paste it instead.");
      source = (await readImage(`data:${media.mimeType};base64,${media.data}`)).text;
    }
    const { locale } = await calendarStatus();
    const builtin = readBuiltIn(source, locale);
    const shown = withDefaultLength(builtin, locale);
    const { localAiModels, readerVote } = global.SnapCal;
    const tooLong = source.length > (localAiModels?.MAX_TEXT_LENGTH ?? 12000);
    const local = source.trim() && !tooLong ? await readWithLocalAi(source) : null;
    if (!local) {
      const notice = tooLong ? await localAiNotice("This is too long for the on-device AI, so") : "";
      return { events: notice ? withNote(shown, notice) : shown, notice };
    }
    if (local.skipped) return { events: shown, notice: "" };
    const plans = local.plans ?? [];
    const { events, usedAi } = readerVote.combine(
      builtin,
      plans.map((plan) => plan.events ?? [])
    );
    if (usedAi) {
      return {
        events: events.map((event) => calendarUrl.withDefaultEnd({ ...event, aiExtracted: true })),
        notice: "",
      };
    }
    const asked = plans.flatMap((plan) => plan.questions ?? []);
    const failed = local.error || plans.find((plan) => plan.error)?.error;
    const notice = failed
      ? `${failed.replace(/([^.])$/, "$1.")} The built-in reader read this instead. Check the details.`
      : asked.length
        ? `The on-device AI asked: ${asked[0]} The built-in reader read this instead. Check the details.`
        : "";
    return { events: notice ? withNote(shown, notice) : shown, notice };
  }

  /** Adds a note about how the events were read to each one's checks. */
  const withNote = (events, message) =>
    events.map((event) => ({ ...event, checks: [...(event.checks ?? []), { field: "source", message }] }));

  /** A note for text the on-device AI skipped, only when it's turned on. */
  async function localAiNotice(reason) {
    const settings = await send({ type: "LOCAL_AI_MODE" }).catch(() => null);
    return settings?.ok && settings.mode !== "off" ? `${reason} the built-in reader read it. Check the details.` : "";
  }

  /**
   * The built-in reader's events for short text it's sure of ("math lecture monday 9-10AM"), or null
   * (readerVote.builtinConfidence). Such text skips the AI: it's slower there and can only add mistakes.
   * @param {string} text
   */
  async function readSimpleText(text) {
    const { readerVote, alternatives } = global.SnapCal;
    if (!readerVote || String(text ?? "").length > 300) return null;
    const { locale } = await calendarStatus();
    const builtin = readBuiltIn(String(text), locale);
    return readerVote.builtinConfidence(text, builtin, { alternatives }).sure
      ? withDefaultLength(builtin, locale)
      : null;
  }

  /**
   * The events in selected text or media, read by the best reader available:
   *  0. The built-in reader alone, for short text it's sure of (readSimpleText).
   *  1. Gemini, for accounts with AI access (the server decides). Its failures stay explicit, except a
   *     reached daily or per-minute limit: then it's read on this computer, with a note to check it.
   *  2. Otherwise on this computer: the on-device AI checked by the built-in reader, when it's turned on
   *     and downloaded in Settings, or else the built-in reader alone. Images are read with OCR first.
   * Events read by an AI are marked `aiExtracted`.
   * @param {string} text
   * @param {{ media?: { mimeType: string, data: string } }} [options] Selected image or PDF data.
   */
  async function parseText(text, options = {}) {
    const simple = options.media ? null : await readSimpleText(text);
    if (simple) return simple;
    if (await geminiAvailable()) {
      try {
        return (await readWithGemini(text, options)).events;
      } catch (error) {
        if (error.code !== "ai-limit") throw error;
        const { events } = await readOnThisComputer(text, options);
        return withNote(
          events,
          "You've reached the Gemini limit for now, so this was read on this computer. Check the details."
        );
      }
    }
    return (await readOnThisComputer(text, options)).events;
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
    readImage,
    readTextInImage,
    loadFonts,
    parseText,
    mediaFromDataUrl,
    mediaFromFile,
    readWithGemini,
    geminiAvailable,
    GEMINI_MAX_EVENTS,
    saveDraft,
    completeDraft,
  };
})(globalThis);
