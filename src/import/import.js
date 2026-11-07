/**
 * "Add from an image or text" page: for events that aren't on a web page,
 * like a photo of a flyer, a screenshot from another app, or an email.
 * Images are read with the bundled OCR engine on this computer; the event
 * card is the same one shown on web pages.
 */
(function () {
  "use strict";

  const { calendarActions, imageInput, eventPanel } = globalThis.SnapCal;
  /** @type {(id: string) => any} element types vary by id */
  const $ = (id) => document.getElementById(id);
  const isMac = /mac/i.test(/** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform);
  const builtins = {
    Meeting: "Meeting\nDate: \nTime: \nLocation: ",
    Appointment: "Appointment\nDate: \nTime: \nLocation: ",
    Class: "Class\nDate: \nTime: \nLocation: ",
  };
  let templates = {};
  const templateKey = "localEventTemplates";
  function templateBusy(busy, message) {
    $("template-status").textContent = message;
    $("event-template").disabled = busy;
    $("save-template").disabled = busy;
    $("delete-template").disabled = busy || !Object.hasOwn(templates, $("event-template").value);
    $("template-tools").setAttribute("aria-busy", String(busy));
  }
  templateBusy(true, "Loading templates...");
  function renderTemplates() {
    $("event-template").replaceChildren(
      new Option("Choose a template", ""),
      ...Object.keys({ ...builtins, ...templates }).map((name) => new Option(name, name))
    );
  }
  chrome.storage.local
    .get(templateKey)
    .then((stored) => {
      const raw = stored[templateKey];
      if (raw && typeof raw === "object")
        templates = Object.fromEntries(
          Object.entries(raw)
            .filter(([name, value]) => name.length <= 80 && typeof value === "string" && value.length <= 5000)
            .slice(0, 10)
        );
      renderTemplates();
    })
    .catch((error) => showError(error.message))
    .finally(() => templateBusy(false, ""));
  $("event-template").addEventListener("change", () => {
    const name = $("event-template").value;
    if (name) $("text-input").value = { ...builtins, ...templates }[name];
    $("delete-template").disabled = !Object.hasOwn(templates, name);
  });
  $("save-template").addEventListener("click", async () => {
    const text = $("text-input").value.trim();
    const name = text.split("\n")[0]?.trim().slice(0, 80);
    if (!name || text.length > 5000)
      return showError("Use a title on the first line and no more than 5,000 characters.");
    if (Object.keys(templates).length >= 10 && !Object.hasOwn(templates, name))
      return showError("Delete a template before adding another (maximum 10).");
    try {
      templateBusy(true, "Saving template...");
      await chrome.storage.local.set({ [templateKey]: { ...templates, [name]: text } });
      templates = { ...templates, [name]: text };
      renderTemplates();
      $("event-template").value = name;
      showError("");
      $("template-status").textContent = "Template saved on this device.";
    } catch (error) {
      showError(error.message);
      $("template-status").textContent = "";
    } finally {
      templateBusy(false, $("template-status").textContent);
    }
  });
  $("delete-template").addEventListener("click", async () => {
    const name = $("event-template").value;
    if (!Object.hasOwn(templates, name)) return;
    const next = { ...templates };
    delete next[name];
    try {
      templateBusy(true, "Deleting template...");
      await chrome.storage.local.set({ [templateKey]: next });
      templates = next;
      renderTemplates();
      $("delete-template").disabled = true;
      showError("");
      $("template-status").textContent = "Template deleted.";
    } catch (error) {
      showError(error.message);
      $("template-status").textContent = "";
    } finally {
      templateBusy(false, $("template-status").textContent);
    }
  });
  let retryImage = "";
  $("retry-image").addEventListener("click", () => {
    if (retryImage) readImage(retryImage);
  });

  const TABS = ["image", "text", "syllabus", "ics", "ai"];

  /** @param {"image"|"text"|"syllabus"|"ics"|"ai"} name */
  function selectTab(name) {
    if (name === "ai" && new URLSearchParams(location.search).get("assistant") !== "widget") {
      document.dispatchEvent(new Event("open-ai-assistant"));
      return;
    }
    const changed = activeTab() !== name;
    for (const tab of TABS) {
      $(`tab-${tab}`).setAttribute("aria-selected", String(tab === name));
      $(`${tab}-pane`).hidden = tab !== name;
    }
    if (changed) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    // The box is right under the tabs; focusing it mustn't scroll the page (a link to #text opens at the top).
    if (name === "text") $("text-input").focus({ preventScroll: true });
  }
  const activeTab = () => TABS.find((tab) => $(`tab-${tab}`).getAttribute("aria-selected") === "true");

  /** @param {string} message */
  function showError(message) {
    $("input-error").textContent = message;
    $("input-error").hidden = !message;
  }

  // The result panel shows one thing at a time: the syllabus dates, an event card, "done", or the placeholder.
  function showPlaceholder() {
    $("placeholder").hidden = !$("syllabus-review").hidden;
    $("done").hidden = true;
  }

  /**
   * The "done" panel: opened in a tab, or added with one click (with Undo and a link to the event).
   * @param {{ mode: "direct"|"tab", created?: Array<{ htmlLink: string }>, events: object[], fallbackReason?: string }} result
   */
  function showDone(result) {
    const count = result.events.length;
    const direct = result.mode === "direct";
    $("done-title").textContent = direct
      ? count === 1
        ? "Added to Google Calendar"
        : `Added ${count} events to Google Calendar`
      : "Opened in Google Calendar";
    $("done-note").textContent = direct
      ? "It's in your calendar now. Changed your mind? Undo removes it."
      : result.fallbackReason || "Check the details there and press Save.";
    $("undo-button").hidden = !direct;
    $("undo-button").disabled = false;
    $("open-added").hidden = !direct || !result.created?.[0]?.htmlLink;
    if (direct && result.created?.[0]?.htmlLink) $("open-added").href = result.created[0].htmlLink;
    lastResult = result;
    $("done").hidden = false;
  }

  let reviewRevision = 0;
  /** @type {any} */
  let lastResult = null;
  $("undo-button").addEventListener("click", async () => {
    if (!lastResult) return;
    $("undo-button").disabled = true;
    try {
      await calendarActions.undoAdd(lastResult);
      $("done-title").textContent = "Removed from Google Calendar";
      $("done-note").textContent = "Nothing was kept. You can add it again.";
      $("undo-button").hidden = true;
      $("open-added").hidden = true;
      lastResult = null;
    } catch (error) {
      $("done-note").textContent = error.message;
      $("undo-button").disabled = false;
    }
  });

  /** @param {string} text */
  function setStatus(text, { busy = false } = {}) {
    const status = $("preview-status");
    status.replaceChildren();
    if (busy) {
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      spinner.setAttribute("aria-hidden", "true");
      status.append(spinner);
    }
    status.append(text);
  }

  /**
   * Shows the event card for the text that was read.
   * @param {string} text
   * @param {{ source: "image"|"text", readFromImage?: boolean }} options
   */
  async function showCard(text, { source, readFromImage = false }, revision = ++reviewRevision) {
    const [found, theme, calendar] = await Promise.all([
      calendarActions.parseText(text),
      calendarActions.loadTheme(),
      calendarActions.calendarStatus(),
    ]);
    // Several events read on this computer can also be added as one (Gemini's reading is kept as it is).
    const [drafts, combined] = await Promise.all([
      calendarActions.withCategories(found),
      found.length > 1 && !found.some((draft) => draft.aiExtracted)
        ? calendarActions
            .parseText(text, { single: true })
            .then(calendarActions.withCategories)
            .then(([draft]) => draft)
        : null,
    ]);

    if (revision !== reviewRevision) return;
    // A card for a new event replaces an open syllabus list for now (the list is kept as a draft); cancelling
    // the card brings the list back.
    const syllabusOpen = !$("syllabus-review").hidden;
    $("syllabus-review").hidden = true;
    $("placeholder").hidden = true;
    $("done").hidden = true;
    /** @type {any} */
    let added = null;
    await eventPanel.openEventPanel(drafts, {
      source,
      foundText: text.length > 0,
      capturedText: text,
      readFromImage,
      combinedDraft: combined,
      theme,
      container: $("card-slot"),
      findEarlierCopy: calendarActions.findEarlierCopy,
      calendar,
      findConflicts: calendarActions.findConflicts,
      onRetry: source === "image" ? () => readImage(retryImage) : null,
      onSubmit: async (events, options) => {
        const result = await calendarActions.sendToCalendar(events, source, options);
        // Several adds from one card (one at a time) show up together.
        added =
          added && added.mode === result.mode
            ? {
                ...result,
                created: [...(added.created ?? []), ...(result.created ?? [])],
                recordIds: [...(added.recordIds ?? []), ...(result.recordIds ?? [])],
                events: [...added.events, ...result.events],
              }
            : result;
      },
    });
    if (revision !== reviewRevision) return;
    // The card closed: either everything was added or the user cancelled.
    if (added) showDone(added);
    else {
      if (syllabusOpen && globalThis.SnapCal.syllabusMode.hasItems()) $("syllabus-review").hidden = false;
      showPlaceholder();
    }
  }

  /** @param {string} dataUrl */
  async function readImage(dataUrl) {
    const revision = ++reviewRevision;
    retryImage = dataUrl;
    $("retry-image").hidden = true;
    showError("");
    selectTab("image");
    $("preview").hidden = false;
    $("preview-image").src = dataUrl;
    $("drop-zone").classList.add("compact");
    setStatus("Reading the text in the image…", { busy: true });
    try {
      const text = await calendarActions.readTextInImage(dataUrl);
      if (revision !== reviewRevision) return;
      setStatus(
        text ? "Done. Check the event on the right." : "No readable text found. Fill in the details on the right."
      );
      await showCard(text, { source: "image", readFromImage: Boolean(text) }, revision);
    } catch (error) {
      if (revision !== reviewRevision) return;
      setStatus("");
      $("retry-image").hidden = false;
      showError(`Couldn't read the image: ${error.message}`);
    }
  }

  /** @param {Blob} file */
  async function readImageFile(file) {
    try {
      originalImage = await imageInput.toDataUrl(file);
      resetPreparation();
      selectTab("image");
      $("preview").hidden = false;
      $("image-tools").hidden = false;
      $("read-prepared").hidden = false;
      await updatePreparation();
      setStatus("Image ready. Adjust it if needed, then read the image.");
    } catch (error) {
      showError(error.message);
    }
  }
  let originalImage = "";
  let preparedImage = "";
  $("ics-drop").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("ics-input").click();
    }
  });
  let rotation = 0;
  let preparationVersion = 0;
  function resetPreparation() {
    rotation = 0;
    $("image-contrast").value = "100";
    for (const edge of ["top", "right", "bottom", "left"]) $("crop-" + edge).value = "0";
  }
  async function updatePreparation() {
    const version = ++preparationVersion;
    $("read-prepared").disabled = true;
    preparedImage = "";
    try {
      const contrast = Number($("image-contrast").value);
      $("contrast-value").textContent = `${contrast}%`;
      const crop = Object.fromEntries(
        ["top", "right", "bottom", "left"].map((edge) => [edge, Number($("crop-" + edge).value)])
      );
      const result = await imageInput.prepare(originalImage, { rotation, contrast, crop: /** @type {any} */ (crop) });
      if (version !== preparationVersion) return;
      preparedImage = result;
      $("preview-image").src = result;
      document.dispatchEvent(new CustomEvent("preparedimage", { detail: { original: originalImage } }));
      showError("");
    } catch (error) {
      showError(error.message);
    } finally {
      if (version === preparationVersion) $("read-prepared").disabled = !preparedImage;
    }
  }
  for (const id of ["image-contrast", "crop-top", "crop-right", "crop-bottom", "crop-left"])
    $(id).addEventListener("change", updatePreparation);
  $("rotate-left").addEventListener("click", () => {
    rotation = (rotation + 270) % 360;
    updatePreparation();
  });
  $("rotate-right").addEventListener("click", () => {
    rotation = (rotation + 90) % 360;
    updatePreparation();
  });
  $("image-reset").addEventListener("click", () => {
    resetPreparation();
    updatePreparation();
  });
  $("read-prepared").addEventListener("click", () => readImage(preparedImage));
  /** An .ics calendar file (chosen or dropped) as editable drafts. */
  async function importIcs(file) {
    selectTab("ics");
    try {
      if (file.size > 2000000) throw new Error("Choose an .ics file smaller than 2 MB.");
      const imported = globalThis.SnapCal.calendarImport.parse(await file.text());
      showError(imported.warnings.join(" "));
      await showRecovered(imported.events, null);
    } catch (failure) {
      showError(failure.message);
    }
  }
  const isIcs = (file) => file.type === "text/calendar" || /\.ics$/i.test(file.name);
  $("ics-input").addEventListener("change", (event) => {
    const [file] = event.target.files || [];
    event.target.value = "";
    if (file) importIcs(file);
  });
  async function showRecovered(events, recoveryId, expectedOwner = null) {
    const revision = ++reviewRevision;
    const [calendar, drafts, theme] = await Promise.all([
      calendarActions.calendarStatus(),
      calendarActions.withCategories(events),
      calendarActions.loadTheme(),
    ]);
    if (revision !== reviewRevision) return;
    if (expectedOwner && (await globalThis.SnapCal.googleAuth.session())?.user.id !== expectedOwner) return;
    const syllabusOpen = !$("syllabus-review").hidden;
    $("syllabus-review").hidden = true;
    $("placeholder").hidden = true;
    $("done").hidden = true;
    let added = false;
    await eventPanel.openEventPanel(drafts, {
      source: "text",
      foundText: true,
      container: $("card-slot"),
      calendar,
      recoveryId,
      theme,
      findEarlierCopy: calendarActions.findEarlierCopy,
      findConflicts: calendarActions.findConflicts,
      onSubmit: async (drafts, options) => {
        showDone(await calendarActions.sendToCalendar(drafts, "text", options));
        added = true;
      },
    });
    if (revision !== reviewRevision) return;
    if (!added) {
      if (syllabusOpen && globalThis.SnapCal.syllabusMode.hasItems()) $("syllabus-review").hidden = false;
      showPlaceholder();
    }
  }

  document.addEventListener("ai-review", (event) => {
    const drafts = /** @type {CustomEvent} */ (event).detail;
    if (
      !Array.isArray(drafts) ||
      !drafts.length ||
      drafts.length > 20 ||
      drafts.some((draft) => !calendarActions || !globalThis.SnapCal.calendarUrl.canOpenDirectly(draft))
    )
      return;
    document.querySelector(".workspace").classList.remove("ai-active");
    globalThis.SnapCal.googleAuth
      .session()
      .then((session) => {
        if (!session || document.getElementById("ai-pane").hidden) return;
        return showRecovered(drafts, null, session.user.id);
      })
      .catch((error) => showError(error.message))
      .finally(() => document.dispatchEvent(new Event("ai-review-closed")));
  });

  /** @param {string} text */
  async function readText(text) {
    setStatus("");
    showError("");
    if (!text.trim()) {
      showError("Paste or type the event's details first.");
      return $("text-input").focus();
    }
    try {
      await showCard(text.trim(), { source: "text" });
    } catch (error) {
      showError(error.message || "Gemini could not extract this event. Nothing was saved.");
    }
  }

  // ---------- Input ----------

  for (const name of TABS) {
    $(`tab-${name}`).addEventListener("click", () => selectTab(/** @type {any} */ (name)));
    $(`tab-${name}`).addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const visibleTabs = TABS.filter((tab) => getComputedStyle($(`tab-${tab}`)).display !== "none");
      const next = visibleTabs[(visibleTabs.indexOf(name) + step + visibleTabs.length) % visibleTabs.length];
      selectTab(/** @type {any} */ (next));
      $(`tab-${next}`).focus({ preventScroll: true });
    });
  }

  // Syllabus mode shares the result panel and the "done" panel (with Undo).
  globalThis.SnapCal.syllabusMode.connect({
    onShow() {
      $("placeholder").hidden = true;
      $("done").hidden = true;
      eventPanel.closeOpenPanel();
    },
    onDone: (result) => showDone(result),
  });

  const dropZone = $("drop-zone");
  dropZone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("file-input").click();
    }
  });
  $("file-input").addEventListener("change", (event) => {
    const [file] = event.target.files ?? [];
    if (file) readImageFile(file);
    event.target.value = "";
  });

  // Dropping works anywhere on the page.
  document.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropZone.classList.add("dragging");
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) dropZone.classList.remove("dragging");
  });
  document.addEventListener("drop", (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
    // A PDF is always a syllabus; an image on the Syllabus tab is read as one too.
    const pdf = Array.from(event.dataTransfer?.files ?? []).find(
      (item) => item.type === "application/pdf" || (!item.type && /\.pdf$/i.test(item.name))
    );
    if (pdf) {
      selectTab("syllabus");
      globalThis.SnapCal.syllabusMode.readFile(pdf);
      return;
    }
    const calendarFile = Array.from(event.dataTransfer?.files ?? []).find(isIcs);
    if (calendarFile) {
      importIcs(calendarFile);
      return;
    }
    const file = imageInput.imageFromDrop(event.dataTransfer);
    const text = event.dataTransfer?.getData("text/plain") ?? "";
    if (file && activeTab() === "syllabus") globalThis.SnapCal.syllabusMode.readFile(file);
    else if (file) readImageFile(file);
    else if (text) {
      $("text-input").value = text;
      selectTab("text");
      readText(text);
    } else showError("Drop an image file, like a PNG or JPEG.");
  });

  // Pasting an image works anywhere; pasting text outside the text box switches to it.
  document.addEventListener("paste", (event) => {
    const file = imageInput.imageFromClipboard(event);
    if (file) {
      event.preventDefault();
      if (activeTab() === "syllabus") globalThis.SnapCal.syllabusMode.readFile(file);
      else readImageFile(file);
      return;
    }
    // Typing fields (the event text, the syllabus box, the card) keep their own pastes.
    const target = /** @type {HTMLElement} */ (event.target);
    if (target.closest?.("textarea, input, [contenteditable]") || target.id === "snapcal-event-panel") return;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (text.trim()) {
      event.preventDefault();
      $("text-input").value = text;
      selectTab("text");
      readText(text);
    }
  });

  $("text-form").addEventListener("submit", (event) => {
    event.preventDefault();
    readText($("text-input").value);
  });
  // Templates is a small menu: a click elsewhere or Escape closes it.
  document.addEventListener("click", (event) => {
    if ($("templates").open && !$("templates").contains(/** @type {Node} */ (event.target)))
      $("templates").open = false;
  });
  $("templates").addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !$("templates").open) return;
    event.stopPropagation();
    $("templates").open = false;
    $("templates").querySelector("summary").focus();
  });
  $("text-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      readText($("text-input").value);
    }
  });

  $("again-button").addEventListener("click", () => {
    $("preview").hidden = true;
    dropZone.classList.remove("compact");
    $("text-input").value = "";
    showPlaceholder();
    selectTab("image");
    dropZone.focus();
  });

  // ---------- Start ----------

  /** Picks up an image or text handed over from the popup. */
  async function takePendingImport() {
    try {
      /** @type {any} */
      const { pendingImport } = await chrome.storage.session.get("pendingImport");
      if (!pendingImport) return;
      await chrome.storage.session.remove("pendingImport");
      if (pendingImport.kind === "image" && typeof pendingImport.dataUrl === "string") {
        await readImage(pendingImport.dataUrl);
      } else if (pendingImport.kind === "text" && typeof pendingImport.text === "string") {
        $("text-input").value = pendingImport.text;
        selectTab("text");
        await readText(pendingImport.text);
      }
    } catch (error) {
      showError(error.message);
    }
  }

  $("paste-key").textContent = isMac ? "⌘V" : "Ctrl+V";
  // #image, #text, #syllabus, or #ics opens that tab (from search in the top bar, and links).
  const tabFromHash = () => {
    const name = location.hash.slice(1);
    if (TABS.includes(name)) selectTab(/** @type {any} */ (name));
  };
  tabFromHash();
  window.addEventListener("hashchange", tabFromHash);
  const recoveredId = new URLSearchParams(location.search).get("draft");
  if (recoveredId) {
    chrome.runtime
      .sendMessage({ type: "RECOVERY_LIST" })
      .then((state) => {
        const draft = state.drafts?.find((entry) => entry.id === recoveredId);
        if (!draft) throw new Error("This draft was deleted or expired.");
        return showRecovered(draft.events, draft.id);
      })
      .catch((error) => showError(error.message));
  } else if (new URLSearchParams(location.search).get("practice") === "1") {
    const text = globalThis.SnapCal.practiceEvent.practiceText();
    selectTab("text");
    $("text-input").value = text;
    readText(text);
  } else {
    takePendingImport();
  }
})();
