/**
 * Toolbar popup: a quick-add field that shows what it understood as you type
 * (and adds with one click when Google Calendar is connected), start a capture
 * on this page, open the "Add from an image, text, or syllabus" page (also by
 * pasting an image here), the last few events added (kept in memory only), the
 * "Share anonymous usage count" switch, and links to settings, the privacy
 * page, and the personal dashboard.
 */
(function () {
  "use strict";

  const { imageInput, settings, usageConfig, eventParser, calendarActions, calendarUrl, recentCaptures, recurrence } =
    globalThis.SnapCal;
  const { localePreferences, dateParser } = globalThis.SnapCal;
  const IMPORT_PAGE = "src/import/import.html";
  const PRIVACY_PAGE = "site/privacy.html";
  const SETTINGS_PAGE = "src/settings/settings.html";
  // The same places as the bar on every extension page (src/ui/app-nav.js).
  const HOME_PAGE = "src/personal/personal.html#overview";
  const DASHBOARD_PAGE = "src/personal/personal.html#planner";
  const PREVIEW_DELAY_MS = 120;
  const recent = recentCaptures.createRecentCaptures(chrome.storage.session);
  let oneClick = false;
  let calendarState = null;
  let recoveryRequired = false;
  const settingsStore = settings.createSettingsStore(chrome.storage.local);
  /** @type {(id: string) => any} element types vary by id */
  const $ = (id) => document.getElementById(id);
  const isMac = /mac/i.test(/** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform);
  // Pages where Chrome never lets extensions run.
  const PROTECTED_PAGE =
    /^(?:chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source):|^https:\/\/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

  async function showShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      const shortcut = commands.find((command) => command.name === "start-snap")?.shortcut ?? "";
      $("shortcut-hint").textContent = shortcut;
      $("shortcut-hint").hidden = !shortcut;
    } catch {
      $("shortcut-hint").hidden = true;
    }
  }

  /** @param {string} message */
  function showError(message) {
    $("popup-message").textContent = message;
    $("popup-message").hidden = !message;
  }

  /**
   * Opens the image-and-text page, handing it something to start with.
   * @param {{ kind: "image", dataUrl: string } | { kind: "text", text: string } | null} pending
   */
  async function openImportPage(pending) {
    if (pending) await chrome.storage.session.set({ pendingImport: pending });
    await chrome.tabs.create({ url: chrome.runtime.getURL(IMPORT_PAGE) });
    window.close();
  }

  /**
   * On Chrome's own pages (like chrome://extensions, where you'd be right after
   * reloading the extension), say so up front instead of failing on click.
   */
  async function checkCurrentPage() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      // Opening this menu lets the extension see the tab's address; Chrome's own pages never share it.
      const isProtected = !tab?.url || PROTECTED_PAGE.test(tab.url);
      $("page-note").hidden = !isProtected;
      $("pick-button").disabled = isProtected;
      // The tile says it's unavailable here, and "Image, text, or syllabus" takes the lead instead.
      document.body.classList.toggle("pick-unavailable", isProtected);
    } catch {
      // If the tab can't be checked, the button still reports problems when clicked.
    }
  }

  async function pickOnPage() {
    showError("");
    $("pick-button").disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({ type: "START_SNAP", mode: "auto" });
      if (!response?.ok) throw new Error(response?.error ?? "Couldn't start.");
      window.close();
    } catch (error) {
      showError(`${error.message} Try “Add from an image or text” instead.`);
    } finally {
      $("pick-button").disabled = !$("page-note").hidden;
    }
  }

  /** The usage switch appears only when the count is set up; turning it off stops the count right away. */
  async function setUpUsageSwitch() {
    if (!usageConfig.USAGE_SERVER) return;
    const toggle = $("usage-toggle");
    toggle.checked = (await settingsStore.get()).shareUsage;
    $("usage-row").hidden = false;
    toggle.addEventListener("change", async () => {
      try {
        await settingsStore.update({ shareUsage: toggle.checked });
      } catch (error) {
        toggle.checked = !toggle.checked;
        showError(error.message);
      }
    });
    $("usage-info").addEventListener("click", () =>
      chrome.tabs.create({ url: chrome.runtime.getURL(`${PRIVACY_PAGE}#usage-count`) })
    );
  }

  $("pick-button").addEventListener("click", pickOnPage);
  $("import-button").addEventListener("click", () => openImportPage(null));
  document.addEventListener("dragover", (event) => {
    if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
    event.preventDefault();
    document.body.classList.add("dragging");
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dragging");
  });
  document.addEventListener("drop", async (event) => {
    event.preventDefault();
    document.body.classList.remove("dragging");
    const file = Array.from(event.dataTransfer?.files ?? []).find((item) => item.type.startsWith("image/"));
    if (!file) return showError("Choose a PNG or JPEG image.");
    $("import-button").disabled = true;
    try {
      await openImportPage({ kind: "image", dataUrl: await imageInput.toDataUrl(file) });
    } catch (error) {
      showError(error.message);
    } finally {
      $("import-button").disabled = false;
    }
  });
  // ---------- Quick add ----------

  const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  /** @param {string} iso */
  const dayLabel = (iso) => {
    const [year, month, day] = iso.split("-").map(Number);
    return dayFormat.format(new Date(year, month - 1, day));
  };
  /** @param {string} time HH:MM */
  const timeLabel = (time) => {
    const clock = calendarState?.locale?.clock;
    const formatter =
      clock && clock !== "auto"
        ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12: clock === "12" })
        : timeFormat;
    return formatter.format(new Date(`2000-01-01T${time}:00`));
  };

  /** @param {string} className @param {string} text @param {number} index */
  function chip(className, text, index) {
    const node = document.createElement("span");
    node.className = `chip ${className}`;
    node.style.setProperty("--i", String(index));
    const label = document.createElement("span");
    label.textContent = text;
    node.append(label);
    return node;
  }

  /** The draft the quick-add text gives, or null when it's empty. */
  function quickDraft() {
    const text = $("quick-input").value.trim();
    if (!text) return null;
    const prefs = localePreferences.sanitize(calendarState?.locale);
    const normalized = localePreferences.normalizeDates(text, prefs.dateOrder);
    const event = dateParser.withDateOrder(prefs.dateOrder, () => eventParser.parseEvent(normalized));
    return localePreferences.apply([event], prefs, text)[0];
  }

  /** Shows what was understood: title, day, time, place, and repeat, as chips. */
  function updatePreview() {
    const draft = quickDraft();
    const chips = [];
    if (draft) {
      if (draft.title) chips.push(["title", draft.title]);
      chips.push(draft.date ? ["when", dayLabel(draft.date)] : ["missing", "No date yet"]);
      if (draft.date) chips.push(["time", draft.startTime ? timeLabel(draft.startTime) : "All day"]);
      if (draft.location) chips.push(["place", draft.location]);
      if (draft.repeat) chips.push(["when", recurrence.describeRecurrence(draft.repeat, draft.date)]);
    }
    $("quick-preview").replaceChildren(...chips.map(([kind, text], index) => chip(kind, text, index)));
    const ready = draft && calendarUrl.canOpenDirectly(draft);
    $("quick-hint").textContent = !draft
      ? "Type an event. Press Enter to review it."
      : oneClick && ready
        ? "Enter saves to the account above. Shift+Enter reviews first."
        : ready
          ? "Enter opens it to check and add."
          : "Add a name and a day, or press Enter to fill in the rest.";
  }

  let previewTimer = 0;
  $("quick-input").addEventListener("input", () => {
    clearTimeout(previewTimer);
    previewTimer = window.setTimeout(updatePreview, PREVIEW_DELAY_MS);
    $("quick-done").hidden = true;
  });

  /** @type {any} */
  let lastAdded = null;
  let reviewNext = false;
  let submitting = false;

  /** One-click add straight from the popup; false when it should open for review instead. */
  async function addDirectly(text) {
    const [draft] = await calendarActions.parseText(text);
    if (!oneClick || !calendarUrl.canOpenDirectly(draft)) return false;
    const [withCategory] = await calendarActions.withCategories([draft]);
    const result = await calendarActions.sendToCalendar([withCategory], "text", {
      saveOnly: true,
      expectedEmail: calendarState?.email || "",
      calendarId: calendarState?.preferences?.calendarId,
    });
    if (result.mode !== "direct") return true; // it opened in a Calendar tab instead
    lastAdded = result;
    $("quick-done-text").textContent = "Added to Google Calendar";
    $("quick-undo").hidden = false;
    const link = result.created?.[0]?.htmlLink ?? "";
    $("quick-open").hidden = !link;
    if (link) $("quick-open").href = link;
    $("quick-done").hidden = false;
    $("quick-input").value = "";
    updatePreview();
    await showRecent();
    return true;
  }

  $("quick-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (recoveryRequired || submitting) return;
    const text = $("quick-input").value.trim();
    if (!text) return $("quick-input").focus();
    const review = reviewNext;
    reviewNext = false;
    submitting = true;
    $("quick-input").readOnly = true;
    $("quick-submit").disabled = true;
    try {
      if (review || !(await addDirectly(text))) await openImportPage({ kind: "text", text });
    } catch (error) {
      if (error.jobId && !["batch", "auth", "scope", "setup", "invalid"].includes(error.code)) {
        recoveryRequired = true;
        $("quick-recovery").hidden = false;
      }
      showError(error.message);
    } finally {
      submitting = false;
      $("quick-input").readOnly = false;
      $("quick-submit").disabled = recoveryRequired;
    }
  });
  // Shift+Enter always opens the card to review first.
  $("quick-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.shiftKey && !submitting) {
      reviewNext = true;
      event.preventDefault();
      $("quick-form").requestSubmit();
    }
  });
  $("quick-undo").addEventListener("click", async () => {
    if (!lastAdded) return;
    $("quick-undo").disabled = true;
    try {
      await calendarActions.undoAdd(lastAdded);
      $("quick-done-text").textContent = "Removed from Google Calendar";
      $("quick-undo").hidden = true;
      $("quick-open").hidden = true;
      lastAdded = null;
      await showRecent();
    } catch (error) {
      showError(error.message);
    } finally {
      $("quick-undo").disabled = false;
    }
  });

  // ---------- Recent (in memory until Chrome closes) ----------

  async function showRecent() {
    let items = [];
    try {
      items = await recent.list();
    } catch {
      // Without session storage the list just stays hidden.
    }
    $("recent").hidden = items.length === 0;
    $("recent-list").replaceChildren(
      ...items.map((item) => {
        const [year, month, day] = item.date.split("-").map(Number);
        const date = new Date(year, month - 1, day);
        const link = document.createElement("a");
        link.href = item.link || `https://calendar.google.com/calendar/r/day/${year}/${month}/${day}`;
        link.target = "_blank";
        link.rel = "noopener";
        const badge = document.createElement("span");
        badge.className = "recent-day";
        badge.setAttribute("aria-hidden", "true");
        const monthLabel = document.createElement("small");
        monthLabel.textContent = new Intl.DateTimeFormat(undefined, { month: "short" }).format(date);
        const dayNumber = document.createElement("strong");
        dayNumber.textContent = String(day);
        badge.append(monthLabel, dayNumber);
        const text = document.createElement("span");
        text.className = "recent-text";
        const title = document.createElement("strong");
        title.textContent = item.title;
        const when = document.createElement("span");
        when.textContent = [dayLabel(item.date), item.startTime ? timeLabel(item.startTime) : "", item.location]
          .filter(Boolean)
          .join(" · ");
        text.append(title, when);
        link.append(badge, text);
        const row = document.createElement("li");
        row.append(link);
        return row;
      })
    );
  }

  async function showMode() {
    const status = await calendarActions.calendarStatus();
    calendarState = status;
    oneClick = status.connected;
    $("mode-chip").hidden = !oneClick;
    $("quick-submit").setAttribute("aria-label", oneClick ? "Save to Calendar" : "Review and edit");
    $("quick-submit").title = oneClick ? "Save to Calendar" : "Review and edit";
    $("destination-account").hidden = !oneClick;
    if (oneClick)
      $("destination-account").textContent =
        `${status.email || "Connected account"} · ${status.calendars.find((entry) => entry.id === status.preferences.calendarId || (status.preferences.calendarId === "primary" && entry.primary))?.name || status.preferences.calendarId}`;
    updatePreview();
  }
  document.addEventListener("paste", async (event) => {
    const file = imageInput.imageFromClipboard(event);
    if (!file) return; // pasted text goes into the quick-add box as usual
    event.preventDefault();
    try {
      await openImportPage({ kind: "image", dataUrl: await imageInput.toDataUrl(file) });
    } catch (error) {
      showError(error.message);
    }
  });
  /** Opens one of the extension's pages in a new tab and closes the popup. */
  function openPage(path) {
    chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    window.close();
  }
  $("brand-home").addEventListener("click", () => openPage(HOME_PAGE));
  $("home-button").addEventListener("click", () => openPage(HOME_PAGE));
  $("dashboard-button").addEventListener("click", () => openPage(DASHBOARD_PAGE));
  $("settings-button").addEventListener("click", () => openPage(SETTINGS_PAGE));
  $("privacy-button").addEventListener("click", () => openPage("src/workspace/workspace.html"));

  $("paste-key").textContent = isMac ? "⌘V" : "Ctrl+V";
  showShortcut();
  checkCurrentPage();
  showRecent();
  showMode().catch(() => {
    // Without the background, quick add opens the review page as before.
  });
  setUpUsageSwitch().catch(() => {
    // Without settings, the switch stays hidden and the background keeps its last choice.
  });
})();
