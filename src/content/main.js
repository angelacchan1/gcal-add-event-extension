/**
 * Content-script entry point. Runs one flow, chosen by background.js:
 *
 *  screenshot: click an event or drag a box → read the page text in it (and
 *              the text inside pictures, with OCR) + capture an image → event card
 *  highlight:  use the highlighted text → event card
 *  image:      read one picture on the page (right-click → "Add event from this image")
 *  auto:       highlight when text is highlighted, screenshot otherwise
 *
 * Every flow ends the same way: the page's own event data (schema.org) fills
 * in exact details when it matches, categories follow what the user taught,
 * and the card checks for problems and earlier copies before adding.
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
    pageEvents,
    structuredData,
    calendarActions,
    fontFiles,
    theme: designTokens,
  } = SnapCal;

  // When at least this share of the box is pictures (a flyer), read the pictures with OCR.
  const PICTURE_COVERAGE_FOR_OCR = 0.4;
  // How long to wait for the extension's fonts before showing the UI in the system font.
  const FONT_WAIT_MS = 300;
  const LOG_PREFIX = "[GCal Add Event]";

  // Each snap gets a number. Starting a new one (say, pressing the shortcut again) closes the
  // old overlay or card, and an older snap still reading an image won't open its card late.
  const runId = (SnapCal.runCount = (SnapCal.runCount ?? 0) + 1);
  const isLatestRun = () => SnapCal.runCount === runId;
  // A previous completion pill must not appear in a new screenshot.
  document.getElementById?.("snapcal-progress")?.remove();

  const request = SnapCal.pendingRequest ?? { mode: "screenshot" };
  delete SnapCal.pendingRequest;
  // The admin's Auto/Light/Dark choice, for the overlay, progress pill, and card.
  const themeChoice = calendarActions.loadTheme();

  /**
   * Reads the page's own event data. Microdata items inside the box (for a
   * screenshot) are known to be the captured events even before matching names.
   * @param {Box|null} box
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
   * @param {string} text what was visibly selected (all Gemini sees)
   * @param {{ source: "screenshot"|"highlight"|"image", imageDataUrl?: string|null, readFromImage?: boolean, box?: Box|null, headline?: string, localText?: string }} options
   *   `localText`: what the built-in reader reads, when it should also see a picture's description
   */
  async function openCard(
    text,
    { source, imageDataUrl = null, readFromImage = false, box = null, headline = "", localText = text }
  ) {
    if (!isLatestRun()) return;
    const [found, theme, calendar] = await Promise.all([
      calendarActions.parseText(text, { localText }),
      themeChoice,
      calendarActions.calendarStatus(),
    ]);
    if (!isLatestRun()) return;
    // Gemini reads only what was selected. What the built-in reader read is improved as it always has been:
    // the page's own event data fills in exact details, a flyer is named by its biggest words, and several
    // events can also be added as one.
    const local = !found.some((draft) => draft.aiExtracted);
    const page = local ? readPageEvents(box) : { all: [], inBox: [] };
    const { drafts: matched, usedPageData } = local
      ? structuredData.applyPageEvents(found, page.all, { capturedText: localText, inBox: page.inBox })
      : { drafts: found, usedPageData: false };
    // A flyer read from an image is named by its biggest words, not its first line ("Co-Sponsored by").
    const headlineTitle =
      local && headline && matched.length === 1 && !usedPageData ? SnapCal.eventParser.titleFromHeadline(headline) : "";
    if (headlineTitle) matched[0] = { ...matched[0], title: headlineTitle };
    const [drafts, combined] = await Promise.all([
      calendarActions.withCategories(matched),
      local && matched.length > 1 && !usedPageData
        ? calendarActions
            .parseText(localText, { single: true })
            .then(calendarActions.withCategories)
            .then(([draft]) => draft)
        : Promise.resolve(null),
    ]);
    if (typeof location !== "undefined" && /^https?:$/.test(location.protocol)) {
      for (let index = 0; index < drafts.length; index++)
        drafts[index] = SnapCal.eventLinks.withSourceLink(drafts[index], location.href);
    }

    if (!isLatestRun()) return;
    // Right-click → "… straight to Google Calendar" skips the card: saved straight away when Calendar is
    // connected, otherwise a filled-in Calendar tab. Other captures follow Settings → After a capture: show
    // the card (the default), open a filled-in Calendar tab, or save straight away (only while Google
    // Calendar is connected; otherwise the card shows instead).
    const after = request.direct
      ? calendar.connected
        ? "save"
        : "open"
      : (calendar.preferences?.afterCapture ?? "card");
    if (after === "open" || (after === "save" && calendar.connected)) {
      // Text was read, but nothing in it resembles an event or a plan.
      const noEventFound = Boolean(text) && !usedPageData && !drafts.some(SnapCal.eventParser.looksLikeEvent);
      await addWithoutCard(drafts, { source, save: after === "save", calendar, theme, noEventFound });
      return;
    }
    await SnapCal.eventPanel.openEventPanel(drafts, {
      source,
      foundText: text.length > 0 || usedPageData,
      capturedText: text,
      readFromImage,
      imageDataUrl,
      combinedDraft: combined,
      theme,
      findEarlierCopy: calendarActions.findEarlierCopy,
      calendar,
      findConflicts: calendarActions.findConflicts,
      onSubmit: async (events, options) => {
        const result = await calendarActions.sendToCalendar(events, source, options);
        if (result.mode === "direct") showAdded(result, theme);
        else if (result.fallbackReason) progress.showProgress(result.fallbackReason, { theme, loading: false });
      },
      onRetry: source === "screenshot" ? runScreenshotFlow : null,
    });
  }

  /**
   * The travel block the card would add: on when Settings says so, for a timed event at a street address.
   * @param {any} draft
   * @param {any} calendar the calendar status (its preferences)
   */
  function withTravel(draft, calendar) {
    const travel = calendar.preferences?.travel;
    const atAddress = Boolean(draft.startTime) && Boolean(SnapCal.travel?.looksOffCampus(draft.location ?? ""));
    return { ...draft, travelMinutes: travel?.autoOn && atAddress ? travel.minutes : 0 };
  }

  /**
   * Adds the captured events without the card (Settings → After a capture): a filled-in Calendar tab for
   * each, or saved straight to the connected calendar, with the reminders and travel block the card would
   * add, and Undo. Without a title and a valid date, or when the text isn't an event, nothing opens;
   * a short note says so.
   * @param {any[]} drafts
   * @param {{ source: string, save: boolean, calendar: any, theme: string, noEventFound?: boolean }} options
   */
  async function addWithoutCard(drafts, { source, save, calendar, theme, noEventFound = false }) {
    const notify = (/** @type {string} */ message) => {
      if (!message || !isLatestRun()) return;
      const notice = progress.showProgress(message, { theme, loading: false });
      setTimeout(() => notice.close(), 6500);
    };
    if (noEventFound) {
      notify("No event found. The captured text doesn't look like an event. Try selecting the event again.");
      return;
    }
    if (!drafts.length || !drafts.every(SnapCal.calendarUrl.canOpenDirectly)) {
      const instead = request.direct
        ? "use the right-click item without “straight” to fill them in on the card"
        : "choose “Show the card” in Settings";
      notify(`This needs an event name and a valid date. Capture text with both, or ${instead}.`);
      return;
    }
    try {
      const preferences = await calendarActions.loadDirectPreferences();
      const ready = drafts.map((draft) => {
        const event = SnapCal.calendarUrl.directDefaults(draft, preferences);
        return save ? withTravel(event, calendar) : event;
      });
      const send = () =>
        calendarActions.sendToCalendar(
          ready,
          source,
          save
            ? {
                saveOnly: true,
                calendarId: calendar.preferences?.calendarId,
                colorId: calendar.preferences?.colorId,
                expectedEmail: calendar.email || "",
              }
            : { openOnly: true }
        );
      const duplicates = await Promise.all(drafts.map((draft) => calendarActions.findEarlierCopy(draft)));
      if (duplicates.some(Boolean)) {
        progress.showProgress(save ? "You already added this event." : "This event was already opened in Calendar.", {
          theme,
          loading: false,
          action: {
            label: save ? "Add again" : "Open again",
            run: () => {
              send()
                .then((result) => result.mode === "direct" && showAdded(result, theme))
                .catch((error) => progress.showProgress(error.message, { theme, loading: false }));
            },
          },
        });
        return;
      }
      const result = await send();
      if (result.mode === "direct") return showAdded(result, theme);
      const guesses = drafts.flatMap((draft) => draft.checks ?? []).map((check) => check.message);
      notify(
        guesses.length ? `${result.fallbackReason || "Opened Calendar."} ${guesses.join(" ")}` : result.fallbackReason
      );
    } catch (error) {
      notify(error.message || "Couldn't reach Google Calendar. Please try again.");
    }
  }

  /**
   * After a one-click add: "Added to Google Calendar · Undo · Open".
   * @param {{ created?: Array<{ htmlLink: string }>, events: object[] }} result
   * @param {string} theme
   */
  function showAdded(result, theme) {
    const count = result.events.length;
    const link = result.created?.[0]?.htmlLink ?? "";
    const toast = SnapCal.cardWidgets.showAddedToast(
      count === 1 ? "Added to Google Calendar" : `Added ${count} events to Google Calendar`,
      {
        theme,
        actions: [
          {
            label: "Undo",
            run: async () => {
              await calendarActions.undoAdd(result);
              toast.setMessage(count === 1 ? "Removed from Google Calendar" : `Removed ${count} events`);
            },
          },
          ...(link ? [{ label: "Open", run: () => void window.open(link, "_blank", "noopener") }] : []),
        ],
      }
    );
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

  /** @param {string} imageDataUrl */
  /** @returns {Promise<{ text: string, headline: string }>} */
  async function readImageWithProgress(imageDataUrl) {
    return progress
      .withProgress("Reading the text in the image…", () => calendarActions.readImage(imageDataUrl), {
        theme: await themeChoice,
        successMessage: "Image read complete",
      })
      .catch((error) => {
        console.warn(LOG_PREFIX, "OCR failed:", error);
        return { text: "", headline: "" };
      });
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

  /**
   * Highlight flow. Prefers the live selection because it keeps line breaks;
   * Chrome's menu text collapses them. Text highlighted inside a frame is
   * read by the background and arrives with the request.
   */
  async function runHighlightFlow() {
    const text = (request.fromFrame ? "" : liveSelectionText()) || request.selectionText?.trim() || "";
    await openCard(text, { source: "highlight", box: request.fromFrame ? null : selectionBox() });
  }

  /**
   * Captures a box of the page and reads it.
   * @param {Box} box
   * @param {{ source: "screenshot"|"image", forceOcr?: boolean, extraText?: string }} options
   */
  async function captureAndRead(box, { source, forceOcr = false, extraText = "" }) {
    const pageText = attempt(() => textExtractor.extractTextInBox(box), "", "read text from the selection");
    const coverage =
      forceOcr || !pageText
        ? 0
        : attempt(() => textExtractor.pictureCoverage(box), 0, "measure pictures in the selection");
    const needsOcr = forceOcr || !pageText || coverage >= PICTURE_COVERAGE_FOR_OCR;

    // Capture before the card opens so the card itself can't appear in the shot.
    // The capture is for the preview and OCR; failing to capture shouldn't block the event.
    const images = await screenshot.captureRegion(box, { includeOcr: needsOcr }).catch((error) => {
      if (!isLatestRun()) return null;
      console.warn(LOG_PREFIX, "Screenshot failed:", error);
      progress.showProgress(error.message, {
        loading: false,
        action: {
          label: "Retry",
          run: () => {
            runScreenshotFlow().catch(console.error);
          },
        },
      });
      return null;
    });
    if (!images || !isLatestRun()) return;

    const { text: imageText, headline } = needsOcr
      ? await readImageWithProgress(images.ocr)
      : { text: "", headline: "" };

    // What's visible comes first: a flyer's own words, then the page's text in the box.
    const seen = [imageText, forceOcr ? "" : pageText].filter(Boolean).join("\n");
    // Only what's visible goes to Gemini. A picture's description (alt text) isn't on screen, and on social
    // sites it's often the whole post caption, whose dates would add events of their own. So the built-in
    // reader uses it only when nothing visible has a date.
    const hidden = forceOcr
      ? extraText
      : attempt(() => textExtractor.altTextInBox(box), "", "read picture descriptions in the selection");
    await openCard(seen, {
      source,
      imageDataUrl: images?.preview ?? null,
      readFromImage: Boolean(imageText),
      box,
      headline,
      localText: hasDate(seen) || !hidden ? seen : [seen, hidden].filter(Boolean).join("\n"),
    });
  }

  /** @param {string} text */
  const hasDate = (text) => Boolean(text) && SnapCal.dateParser.findDateRange(text).start !== null;

  async function runScreenshotFlow() {
    const box = await selectionOverlay.selectRegion(document, { theme: await themeChoice });
    if (box) await captureAndRead(box, { source: "screenshot" });
  }

  /**
   * The picture that was right-clicked: the largest one showing that address.
   * @param {string} srcUrl
   * @returns {HTMLImageElement|null}
   */
  function findImage(srcUrl) {
    const area = (image) => image.getBoundingClientRect().width * image.getBoundingClientRect().height;
    return (
      Array.from(document.images)
        .filter((image) => srcUrl && (image.currentSrc === srcUrl || image.src === srcUrl) && area(image) > 0)
        .sort((a, b) => area(b) - area(a))[0] ?? null
    );
  }

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

  /** Right-click → "Add event from this image". */
  async function runImageFlow() {
    const image = findImage(request.srcUrl ?? "");
    // If the picture can't be found (a CSS background, say), let the user pick the area instead.
    if (!image) return runScreenshotFlow();

    image.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await nextFrame();
    await nextFrame();
    const rect = image.getBoundingClientRect();
    const box = {
      left: Math.max(0, rect.left),
      top: Math.max(0, rect.top),
      right: Math.min(window.innerWidth, rect.right),
      bottom: Math.min(window.innerHeight, rect.bottom),
    };
    await captureAndRead(box, { source: "image", forceOcr: true, extraText: image.alt?.trim() ?? "" });
  }

  /** Registers the extension's fonts with the page (once), so the overlay and card use them. */
  async function addBundledFonts() {
    if (fontFiles.hasFamily(document, designTokens.FONT_FAMILY)) return;
    fontFiles.addToDocument(document, await calendarActions.loadFonts(), designTokens.FONT_WEIGHTS);
  }

  /** Waits briefly for the fonts; if they're slow or fail, the system font is used. */
  function fontsOrTimeout() {
    const fonts = addBundledFonts().catch((error) => console.warn(LOG_PREFIX, "Couldn't load the fonts:", error));
    const timeout = new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS));
    return Promise.race([fonts, timeout]);
  }

  const FLOWS = { highlight: runHighlightFlow, screenshot: runScreenshotFlow, image: runImageFlow };
  const mode = request.mode === "auto" ? (liveSelectionText() ? "highlight" : "screenshot") : request.mode;

  fontsOrTimeout()
    .then(() => (FLOWS[mode] ?? runScreenshotFlow)())
    .catch((error) => {
      if (!isLatestRun()) return;
      console.error(LOG_PREFIX, error);
      progress.showProgress(error.message || "Couldn't read the event. Nothing was saved.", { loading: false });
    });
})(globalThis);
