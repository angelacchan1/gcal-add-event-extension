/**
 * Settings page: what happens after a capture (the card, a filled-in Calendar tab, or saving straight
 * away), connecting Google Calendar (then the card's Add saves straight away), which calendar and color,
 * conflict warnings, reminder presets per category, travel time, and the theme. Everything saves as soon
 * as it changes.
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
    "retain-source": "retainSource",
    "ocr-language": "ocrLanguage",
  };
  for (const [id, key] of Object.entries(localeControls))
    $(id).addEventListener("change", async () => {
      try {
        const value =
          id === "retain-source" ? $(id).checked : id === "default-duration" ? Number($(id).value) : $(id).value;
        if (
          key === "ocrLanguage" &&
          value !== "eng" &&
          !(await ask({ type: "OCR_LANGUAGES" })).installed.includes(value)
        )
          throw new Error("Download this language pack below before selecting it.");
        locale = localeStore.sanitize({ ...locale, [key]: value });
        await chrome.storage.local.set({ [localeStore.KEY]: locale });
        saved();
        reportLocale(id, "");
      } catch (error) {
        reportLocale(id, error.message);
        if (id === "retain-source") $(id).checked = locale[key];
        else $(id).value = String(locale[key]);
      }
    });
  async function renderPacks() {
    const response = await ask({ type: "OCR_LANGUAGES" });
    $("language-packs").replaceChildren(
      ...Object.entries(SnapCal.ocrLanguages.PACKS).map(([code, pack]) => {
        const installed = response.installed?.includes(code);
        const control = el("button", { className: "button ghost", type: "button" }, [
          installed ? "Remove" : "Download",
        ]);
        control.addEventListener("click", async () => {
          control.disabled = true;
          try {
            if (!installed && !(await chrome.permissions.request({ origins: [SnapCal.ocrLanguages.ORIGIN] })))
              throw new Error("Download permission was not granted.");
            $("language-status").classList.remove("error");
            $("language-status").textContent = installed
              ? "Removing language..."
              : "Downloading and verifying language data...";
            await ask({ type: installed ? "OCR_REMOVE" : "OCR_DOWNLOAD", language: code });
            if (installed && locale.ocrLanguage === code) {
              locale.ocrLanguage = "eng";
              $("ocr-language").value = "eng";
            }
            $("language-status").textContent = installed
              ? "Language removed."
              : "Language installed. Select it above to use it.";
            await renderPacks();
          } catch (error) {
            $("language-status").textContent = error.message;
            $("language-status").classList.add("error");
          } finally {
            control.disabled = false;
          }
        });
        return el("div", { className: "row" }, [
          el("span", { className: "row-icon", "data-icon": "download", "aria-hidden": "true" }),
          el("span", { className: "row-main" }, [
            el("strong", {}, [pack.name]),
            el("span", { className: "row-note" }, [
              `${(pack.bytes / 1000000).toFixed(1)} MB${installed ? " · on this device" : ""}`,
            ]),
          ]),
          control,
        ]);
      })
    );
  }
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
   * @param {"adding-message"|"locale-message"|"reminders-message"} [where]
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
    if (id !== "ocr-language") return showError(message, "locale-message");
    $("language-status").textContent = message;
    $("language-status").classList.toggle("error", Boolean(message));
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
      if (id === "retain-source") $(id).checked = locale[key];
      else $(id).value = String(locale[key]);
    }
    $("live-duplicates").checked = preferences.liveDuplicates;
    renderPacks().catch((error) => {
      $("language-status").textContent = error.message;
    });
    check(themeGroup, "data-theme-choice", (await settingsStore.get()).theme);
    render();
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
