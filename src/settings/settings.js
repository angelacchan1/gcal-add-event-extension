/**
 * Settings page: what happens after a capture (the card, a filled-in Calendar tab, or saving straight
 * away), connecting Google Calendar (then the card's Add saves straight away), which calendar and color,
 * conflict warnings, the on-device AI, reminder presets per category, travel time, and the theme.
 * Everything saves as soon as it changes.
 */
(function () {
  "use strict";
  const SnapCal = globalThis.SnapCal;

  const { dom, categories, reminders, calendarPreferences, googleCalendar, settings, theme } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  const store = calendarPreferences.createPreferencesStore(chrome.storage.local);
  const settingsStore = settings.createSettingsStore(chrome.storage.local);
  const localeStore = SnapCal.localePreferences;
  let locale = localeStore.defaults();
  const zone = $("default-zone");
  zone.append(new Option("Device time zone", ""));
  for (const group of SnapCal.timeZones.groupedTimeZones())
    for (const entry of group.zones) zone.append(new Option(entry.label, entry.id));
  const localeControls = {
    "date-order": "dateOrder",
    "clock-format": "clock",
    "default-duration": "duration",
    "default-zone": "timeZone",
  };
  for (const [id, key] of Object.entries(localeControls))
    $(id).addEventListener("change", async () => {
      try {
        const value = id === "default-duration" ? Number($(id).value) : $(id).value;
        locale = localeStore.sanitize({ ...locale, [key]: value });
        await chrome.storage.local.set({ [localeStore.KEY]: locale });
        saved();
        reportLocale(id, "");
      } catch (error) {
        reportLocale(id, error.message);
        $(id).value = String(locale[key]);
      }
    });
  // Reminder choices shown as chips (minutes before).
  const REMINDER_CHIPS = [0, 10, 30, 60, 120, 1440, 2880, 10080];
  const SHORT_LABELS = {
    0: "At start",
    10: "10 min",
    30: "30 min",
    60: "1 hr",
    120: "2 hr",
    1440: "1 day",
    2880: "2 days",
    10080: "1 week",
  };

  /** @type {any} */
  let preferences = calendarPreferences.defaults();
  let account = { connected: false, email: "", calendars: [] };

  // ---------- Feedback ----------

  let savedTimer = 0;
  function saved(text = "Saved") {
    $("saved").textContent = text;
    $("saved").classList.add("show");
    clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => $("saved").classList.remove("show"), 1600);
  }
  /**
   * Shows a problem under the section it belongs to (empty clears it).
   * @param {string} message
   * @param {"adding-message"|"locale-message"|"reminders-message"|"local-ai-message"} [where]
   */
  function showError(message, where = "adding-message") {
    $(where).textContent = message;
    $(where).hidden = !message;
  }
  /**
   * A date, time, or image-reading setting that couldn't be saved says so under its own section.
   * @param {string} id the control's id
   * @param {string} message empty clears it
   */
  function reportLocale(id, message) {
    showError(message, "locale-message");
  }

  /**
   * Saves, then redraws. A chip or swatch that had the keyboard keeps it (the redraw replaces it).
   * @param {Partial<any>} changes
   * @param {"adding-message"|"reminders-message"} [where] where a problem is shown
   */
  async function save(changes, where = "adding-message") {
    const focusKey = /** @type {HTMLElement} */ (document.activeElement)?.dataset?.key;
    try {
      preferences = await store.update(changes);
      saved();
      showError("", where);
      render();
    } catch (error) {
      showError(error.message, where);
    }
    if (focusKey) /** @type {HTMLElement} */ (document.querySelector(`[data-key="${focusKey}"]`))?.focus();
  }

  /** @param {object} message */
  async function ask(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error ?? "Something went wrong.");
    return response;
  }

  // ---------- Segmented controls ----------

  /** Moves a segmented control's pill under its checked button. */
  function placePill(group) {
    const checked = group.querySelector('[aria-checked="true"]');
    const pill = group.querySelector(".segmented-pill");
    if (!checked || !pill) return;
    pill.style.width = `${checked.offsetWidth}px`;
    pill.style.transform = `translateX(${checked.offsetLeft}px)`;
  }

  /**
   * @param {Element} group
   * @param {string} attribute
   * @param {string} value
   */
  function check(group, attribute, value) {
    group.querySelectorAll(`[${attribute}]`).forEach((/** @type {HTMLElement} */ button) => {
      const checked = button.getAttribute(attribute) === value;
      button.setAttribute("aria-checked", String(checked));
      button.tabIndex = checked ? 0 : -1;
    });
    placePill(group);
  }

  // Choices in a group (After a capture, Theme, colors, travel time) move with the arrow keys and
  // Tab goes to the chosen one, like any set of radio buttons.
  document.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const current = /** @type {HTMLElement} */ (event.target);
    const group = current.closest?.('[role="radiogroup"]');
    if (!step || !group || current.getAttribute("role") !== "radio") return;
    event.preventDefault();
    const radios = /** @type {HTMLElement[]} */ ([...group.querySelectorAll('[role="radio"]')]);
    const next = radios[(radios.indexOf(current) + step + radios.length) % radios.length];
    next.focus();
    // "Save straight away" while not connected would open Google's sign-in window: an arrow key only moves
    // there, and Enter or a click chooses it.
    if (next.getAttribute("data-after") === "save" && !account.connected) return;
    next.click();
  });

  // ---------- Adding events ----------

  function renderConnection() {
    const { connected, email } = account;
    $("connection-dot").classList.toggle("on", connected);
    if (connected) $("permissions-link").hidden = true;
    $("connection-title").textContent = connected
      ? `Connected as ${email || "your Google account"}`
      : "Google Calendar isn't connected";
    $("connection-note").textContent = connected
      ? "The card's Add saves straight to your calendar (or opens a Calendar tab, from More actions), and you can choose Save straight away above. Requests go straight from Chrome to Google."
      : "Connect to save events straight to your calendar instead of opening a Calendar tab. It needs permission to add events and list your calendars. Requests go straight from Chrome to Google; nothing passes through our server.";
    $("connect-button").hidden = connected;
    $("disconnect-button").hidden = !connected;
    $("calendar-row").hidden = !connected;
    $("color-row").hidden = !connected;
    $("conflict-row").hidden = !connected;
  }

  function renderCalendars() {
    const select = $("calendar-select");
    select.replaceChildren(
      ...(account.calendars.length ? account.calendars : [{ id: "primary", name: "Your calendar", primary: true }]).map(
        (entry) => el("option", { value: entry.primary ? "primary" : entry.id }, [entry.name])
      )
    );
    select.value = preferences.calendarId;
    if (select.value !== preferences.calendarId) select.value = "primary";
  }

  function renderColors() {
    const swatches = [{ id: "", name: "Calendar color", hex: "" }, ...googleCalendar.EVENT_COLORS];
    $("color-swatches").replaceChildren(
      ...swatches.map((color) => {
        const checked = preferences.colorId === color.id;
        const button = el("button", {
          type: "button",
          role: "radio",
          className: color.id ? "swatch" : "swatch default",
          title: color.name,
          "aria-label": color.name,
          "aria-checked": String(checked),
          tabIndex: checked ? 0 : -1,
          "data-key": `color:${color.id}`,
          style: color.hex ? { "--tone": color.hex } : {},
        });
        button.addEventListener("click", () => save({ colorId: color.id }));
        return button;
      })
    );
    $("color-name").textContent = swatches.find((color) => color.id === preferences.colorId)?.name ?? "Calendar color";
  }

  async function connect() {
    showError("");
    $("connect-button").disabled = true;
    $("connect-button").textContent = "Connecting…";
    try {
      const response = await ask({ type: "CALENDAR_CONNECT" });
      account = { connected: true, email: response.email, calendars: response.calendars };
      preferences = calendarPreferences.sanitize(response.preferences);
      saved("Google Calendar connected");
    } catch (error) {
      showError(error.message);
    } finally {
      $("connect-button").disabled = false;
      $("connect-button").textContent = "Connect Google Calendar";
      render();
    }
  }

  async function disconnect() {
    showError("");
    try {
      const response = await ask({ type: "CALENDAR_DISCONNECT" });
      account = { connected: false, email: "", calendars: [] };
      preferences = calendarPreferences.sanitize(response.preferences);
      saved("Disconnected. Events open in a Calendar tab.");
      render();
      // This browser forgot the access; Google's own page removes it entirely.
      $("connection-note").textContent =
        "Disconnected in this browser. To remove the extension's access from your Google account too, use “Remove access at Google”.";
      $("permissions-link").hidden = false;
    } catch (error) {
      showError(error.message);
    }
  }

  // ---------- Reminders ----------

  function renderReminders() {
    $("reminder-rows").replaceChildren(
      ...categories.CATEGORIES.map((category) => {
        const list = preferences.reminders[category.id];
        const summary = el("span", { className: "row-note" }, [reminders.describe(list)]);
        const defaultChip = el(
          "button",
          {
            type: "button",
            className: "chip",
            "aria-pressed": String(list === null),
            "data-key": `reminder:${category.id}:default`,
          },
          ["Default"]
        );
        defaultChip.addEventListener("click", () =>
          save({ reminders: { ...preferences.reminders, [category.id]: null } }, "reminders-message")
        );
        const chips = REMINDER_CHIPS.map((minutes) => {
          const on = Array.isArray(list) && list.includes(minutes);
          const chip = el(
            "button",
            {
              type: "button",
              className: "chip",
              "aria-pressed": String(on),
              "data-key": `reminder:${category.id}:${minutes}`,
              // Starts with the visible words, so voice control ("click 10 min") finds it.
              "aria-label": `${SHORT_LABELS[minutes]}, ${category.label}: ${reminders.formatMinutes(minutes)}${minutes ? " before" : ""}`,
            },
            [SHORT_LABELS[minutes]]
          );
          chip.addEventListener("click", () => {
            const current = Array.isArray(list) ? list : [];
            const next = on ? current.filter((value) => value !== minutes) : [...current, minutes];
            if (next.length > reminders.MAX_REMINDERS)
              return showError("Google Calendar allows up to 5 reminders.", "reminders-message");
            save({ reminders: { ...preferences.reminders, [category.id]: next } }, "reminders-message");
          });
          return chip;
        });
        // The category's own color, as a dot in its tile (the same color the card uses).
        return el("div", { className: "row stacked" }, [
          el("span", { className: "row-icon category-tile", "aria-hidden": "true" }, [
            el("span", { className: "dot", style: { background: `var(--cat-${category.id})` } }),
          ]),
          el("span", { className: "row-main" }, [el("strong", {}, [category.label]), summary]),
          el("div", { className: "chips", role: "group", "aria-label": `${category.label} reminders` }, [
            defaultChip,
            ...chips,
          ]),
        ]);
      })
    );
  }

  // ---------- Travel time ----------

  function renderTravel() {
    $("travel-toggle").checked = preferences.travel.autoOn;
    $("travel-minutes").replaceChildren(
      ...calendarPreferences.TRAVEL_MINUTES.map((minutes) => {
        const checked = preferences.travel.minutes === minutes;
        const chip = el(
          "button",
          {
            type: "button",
            role: "radio",
            className: "chip",
            "aria-checked": String(checked),
            tabIndex: checked ? 0 : -1,
            "data-key": `travel:${minutes}`,
          },
          [`${minutes} min`]
        );
        chip.addEventListener("click", () => save({ travel: { ...preferences.travel, minutes } }));
        return chip;
      })
    );
  }

  // ---------- On-device AI ----------

  const localAi = SnapCal.localAiModels;
  /** @type {{ mode: string, blocked: string, device: { ok: boolean, reason: string } | null, downloaded: string[], download: { phase?: string, model?: number, models?: number, percent: number } | null }} */
  let localStatus = { mode: localAi.DEFAULT_MODE, blocked: "", device: null, downloaded: [], download: null };
  const gigabytes = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;

  function renderLocalAi() {
    const { mode, blocked, device, downloaded, download } = localStatus;
    check($("local-ai-mode"), "data-local-ai", mode);
    const missing = localAi.downloadSize(mode, downloaded);
    const stored = downloaded.reduce((sum, id) => sum + (localAi.MODELS[id]?.downloadBytes ?? 0), 0);
    let title;
    let note;
    if (download) {
      const which = download.models > 1 ? ` model ${download.model} of ${download.models}` : "";
      title =
        download.phase === "load"
          ? `Getting it ready… ${download.percent}%`
          : `Downloading${which}… ${download.percent}%`;
      note = "It downloads by itself, once, while Chrome is open. Until it's ready, captures use the built-in reader.";
    } else if (device && !device.ok) {
      title = "This computer can't run the on-device AI";
      note = `${device.reason} Captures use the built-in reader.`;
    } else if (blocked && missing && mode !== "off") {
      title = "This computer can't run the on-device AI";
      note = `${blocked} Captures use the built-in reader.`;
    } else if (mode === "off") {
      title = downloaded.length ? "Off, with models still downloaded" : "Off";
      note = downloaded.length
        ? `${gigabytes(stored)} on this computer. Remove the downloads to free the space.`
        : "Captures are read by the built-in reader.";
    } else if (missing) {
      title = "Not downloaded yet";
      note = `${gigabytes(missing)} from Hugging Face, once. It downloads by itself when Chrome starts, unless data saver is on or the disk is nearly full. Until then, captures use the built-in reader.`;
    } else {
      title = "Ready";
      note =
        mode === "maximum"
          ? "Qwen3 4B and 8B read each capture, and vote with the built-in reader."
          : "Qwen3 4B reads each capture, and the built-in reader checks it.";
    }
    $("local-ai-status-title").textContent = title;
    $("local-ai-status").textContent = note;
    $("local-ai-progress").hidden = !download;
    $("local-ai-progress").value = download?.percent ?? 0;
    $("local-ai-download").hidden = Boolean(download) || !missing || device?.ok === false;
    $("local-ai-download").textContent = blocked
      ? `Try anyway (${gigabytes(missing)})`
      : `Download ${gigabytes(missing)} now`;
    $("local-ai-remove").hidden = Boolean(download) || !downloaded.length;
  }

  async function refreshLocalAi() {
    try {
      const status = await ask({ type: "LOCAL_AI_STATUS" });
      localStatus = {
        mode: localAi.sanitize(status).mode,
        blocked: typeof status.blocked === "string" ? status.blocked : "",
        device: status.device ?? null,
        downloaded: Array.isArray(status.downloaded) ? status.downloaded : [],
        download: status.download ?? null,
      };
    } catch (error) {
      showError(error.message, "local-ai-message");
    }
    renderLocalAi();
  }

  document.querySelectorAll("[data-local-ai]").forEach((button) =>
    button.addEventListener("click", async () => {
      const mode = button.getAttribute("data-local-ai");
      if (mode === localStatus.mode) return;
      try {
        // Standard and Maximum accuracy download what's missing straight away; Off stops a download.
        localStatus.mode = (await ask({ type: "LOCAL_AI_SET_MODE", mode })).mode;
        showError("", "local-ai-message");
        saved();
      } catch (error) {
        showError(error.message, "local-ai-message");
      }
      await refreshLocalAi();
    })
  );
  $("local-ai-download").addEventListener("click", async () => {
    $("local-ai-download").disabled = true;
    try {
      showError("", "local-ai-message");
      const { download } = await ask({ type: "LOCAL_AI_DOWNLOAD", mode: localStatus.mode });
      localStatus.download = download ?? { percent: 0 };
    } catch (error) {
      showError(error.message, "local-ai-message");
    } finally {
      $("local-ai-download").disabled = false;
    }
    renderLocalAi();
  });
  $("local-ai-remove").addEventListener("click", async () => {
    $("local-ai-remove").disabled = true;
    try {
      await ask({ type: "LOCAL_AI_REMOVE", ids: localStatus.downloaded });
      saved("Downloads removed");
    } catch (error) {
      showError(error.message, "local-ai-message");
    } finally {
      $("local-ai-remove").disabled = false;
    }
    await refreshLocalAi();
  });
  // The hidden page reports a download's progress to every open extension page.
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "LOCAL_AI_DOWNLOAD_PROGRESS") return;
    if (message.stopped) {
      localStatus.download = null;
      refreshLocalAi();
    } else if (message.error) {
      localStatus.download = null;
      showError(message.error, "local-ai-message");
      refreshLocalAi();
    } else if (message.done) {
      localStatus.download = null;
      saved("On-device AI ready");
      refreshLocalAi();
    } else {
      localStatus.download = {
        phase: message.phase,
        model: message.model,
        models: message.models,
        percent: message.percent,
      };
      renderLocalAi();
    }
  });

  // ---------- Everything ----------

  function render() {
    check($("after-capture"), "data-after", preferences.afterCapture);
    renderConnection();
    renderCalendars();
    renderColors();
    $("conflict-toggle").checked = preferences.checkConflicts;
    renderReminders();
    renderTravel();
  }

  // After a capture: the card, a Calendar tab, or saving straight away (which first connects Google
  // Calendar; if that's cancelled, the choice stays as it was).
  document.querySelectorAll("[data-after]").forEach((button) =>
    button.addEventListener("click", async () => {
      const choice = button.getAttribute("data-after");
      if (choice === preferences.afterCapture) return;
      if (choice === "save" && !account.connected) {
        check($("after-capture"), "data-after", "save");
        await connect();
        if (!account.connected) return;
      }
      await save({ afterCapture: choice });
    })
  );
  $("connect-button").addEventListener("click", connect);
  $("disconnect-button").addEventListener("click", disconnect);
  $("calendar-select").addEventListener("change", () => save({ calendarId: $("calendar-select").value }));
  $("conflict-toggle").addEventListener("change", () => save({ checkConflicts: $("conflict-toggle").checked }));
  $("live-duplicates").addEventListener("change", () => save({ liveDuplicates: $("live-duplicates").checked }));
  $("travel-toggle").addEventListener("change", () =>
    save({ travel: { ...preferences.travel, autoOn: $("travel-toggle").checked } })
  );

  $("analytics").addEventListener("change", async () => {
    try {
      await settingsStore.update({ shareUsage: $("analytics").checked });
      saved();
    } catch (error) {
      showError(error.message);
    }
  });
  $("draft-saving").addEventListener("change", async () => {
    try {
      const current = localeStore.sanitize((await chrome.storage.local.get(localeStore.KEY))[localeStore.KEY]);
      locale = localeStore.sanitize({ ...current, saveDrafts: $("draft-saving").checked });
      await chrome.storage.local.set({ [localeStore.KEY]: locale });
      saved();
    } catch (error) {
      showError(error.message);
    }
  });
  $("disconnect").addEventListener("click", disconnect);
  $("delete-consent").addEventListener("change", () => {
    $("delete-local").disabled = !$("delete-consent").checked;
  });
  $("delete-local").addEventListener("click", async () => {
    if (!$("delete-consent").checked) return;
    $("delete-local").disabled = true;
    try {
      await ask({ type: "RECOVERY_CLEAR" });
      await chrome.storage.local.remove([
        "analyticsRecords",
        "categoryMemory",
        "addedEventFingerprints",
        "localEventTemplates",
        "undoableEvents",
        "serviceHealth",
      ]);
      await chrome.storage.session.remove("recentCaptures");
      $("delete-consent").checked = false;
      saved("Local data deleted. Calendar events are unchanged.");
    } catch (error) {
      showError(error.message);
    } finally {
      $("delete-local").disabled = !$("delete-consent").checked;
    }
  });

  const themeGroup = $("theme-choice");
  themeGroup.querySelectorAll("[data-theme-choice]").forEach((button) =>
    button.addEventListener("click", async () => {
      const choice = button.getAttribute("data-theme-choice");
      await settingsStore.update({ theme: choice });
      theme.setTheme(document.documentElement, choice);
      check(themeGroup, "data-theme-choice", choice);
      saved();
    })
  );
  window.addEventListener("resize", () => document.querySelectorAll(".segmented").forEach(placePill));

  (async () => {
    preferences = await store.get();
    locale = localeStore.sanitize((await chrome.storage.local.get(localeStore.KEY))[localeStore.KEY]);
    for (const [id, key] of Object.entries(localeControls)) {
      $(id).value = String(locale[key]);
    }
    $("analytics").checked = (await settingsStore.get()).shareUsage;
    $("draft-saving").checked = locale.saveDrafts;
    $("live-duplicates").checked = preferences.liveDuplicates;
    check(themeGroup, "data-theme-choice", (await settingsStore.get()).theme);
    render();
    refreshLocalAi();
    await document.fonts.ready;
    document.querySelectorAll(".segmented").forEach(placePill);
    try {
      account = await ask({ type: "CALENDAR_ACCOUNT" });
    } catch {
      account = { connected: false, email: "", calendars: [] };
    }
    render();
  })().catch((error) => showError(error.message));
})();

// The section list beside Settings (design P4) marks the section you're reading.
(function () {
  "use strict";
  const links = /** @type {HTMLAnchorElement[]} */ ([...document.querySelectorAll(".settings-nav a")]);
  if (!links.length) return;
  const sections = links.map((link) => document.getElementById(link.hash.slice(1))).filter(Boolean);
  const mark = (id) => links.forEach((link) => link.setAttribute("aria-current", String(link.hash === `#${id}`)));
  // The section you're in is the last one whose heading has passed the line just under the bar (the same
  // line a jump lands it on: scroll-margin-top in settings-shell.css). At the very bottom, the last one.
  function current() {
    const line = (parseFloat(getComputedStyle(sections[0]).scrollMarginTop) || 0) + 8;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return sections.at(-1).id;
    let id = sections[0].id;
    for (const section of sections) if (section.getBoundingClientRect().top <= line) id = section.id;
    return id;
  }
  // Choosing a section marks it at once and holds it while the page scrolls there, so the marker doesn't
  // flicker through every section on the way, or settle on the one above when the last few can't reach the top.
  let held = "";
  let release = 0;
  function hold(id) {
    held = id;
    mark(id);
    clearTimeout(release);
    release = window.setTimeout(() => (held = ""), 1200);
  }
  for (const link of links) link.addEventListener("click", () => hold(link.hash.slice(1)));
  addEventListener("scrollend", () => {
    if (!held) return;
    clearTimeout(release);
    held = "";
  });
  let frame = 0;
  addEventListener(
    "scroll",
    () => {
      // Without scrollend (older browsers), let go shortly after the scrolling stops.
      if (held) {
        clearTimeout(release);
        release = window.setTimeout(() => (held = ""), 250);
      }
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!held) mark(current());
      });
    },
    { passive: true }
  );
  const start = location.hash.slice(1);
  if (sections.some((section) => section.id === start)) hold(start);
  else mark(current());
})();
