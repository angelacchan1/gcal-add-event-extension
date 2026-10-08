/**
 * Settings page: how events reach Google Calendar (a filled-in tab, or one-click add after
 * connecting Calendar), which calendar and color, conflict warnings, reminder presets per
 * category, travel time, and the theme. Everything saves as soon as it changes.
 */
(function () {
  "use strict";

  const { dom, categories, reminders, calendarPreferences, googleCalendar, settings, theme } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  const store = calendarPreferences.createPreferencesStore(chrome.storage.local);
  const settingsStore = settings.createSettingsStore(chrome.storage.local);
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
  function showError(message) {
    $("adding-message").textContent = message;
    $("adding-message").hidden = !message;
  }

  /** @param {Partial<any>} changes */
  async function save(changes) {
    try {
      preferences = await store.update(changes);
      saved();
      render();
    } catch (error) {
      showError(error.message);
    }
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
    group.querySelectorAll(`[${attribute}]`).forEach((button) => {
      button.setAttribute("aria-checked", String(button.getAttribute(attribute) === value));
    });
    placePill(group);
  }

  // ---------- Adding events ----------

  function renderConnection() {
    const { connected, email } = account;
    $("connection-dot").classList.toggle("on", connected);
    if (connected) $("permissions-link").hidden = true;
    $("connection-title").textContent = connected
      ? `Connected as ${email || "your Google account"}`
      : "Google Calendar isn't connected";
    $("connection-note").textContent = connected
      ? "One-click add can add events, list your calendars, and check for conflicts. Requests go straight from Chrome to Google."
      : "One-click add needs permission to add events and list your calendars. Requests go straight from Chrome to Google; nothing passes through our server.";
    $("connect-button").hidden = connected;
    $("disconnect-button").hidden = !connected;
    const showDirect = connected && preferences.addMode === "direct";
    $("calendar-row").hidden = !showDirect;
    $("color-row").hidden = !showDirect;
    $("conflict-row").hidden = !showDirect;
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
        const button = el("button", {
          type: "button",
          role: "radio",
          className: color.id ? "swatch" : "swatch default",
          title: color.name,
          "aria-label": color.name,
          "aria-checked": String(preferences.colorId === color.id),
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
      preferences = response.preferences;
      saved("Google Calendar connected");
    } catch (error) {
      showError(error.message);
      if (!account.connected) preferences = await store.update({ addMode: "tab" });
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
      preferences = response.preferences;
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
        const summary = el("p", {}, [reminders.describe(list)]);
        const defaultChip = el("button", { type: "button", className: "chip", "aria-pressed": String(list === null) }, [
          "Default",
        ]);
        defaultChip.addEventListener("click", () =>
          save({ reminders: { ...preferences.reminders, [category.id]: null } })
        );
        const chips = REMINDER_CHIPS.map((minutes) => {
          const on = Array.isArray(list) && list.includes(minutes);
          const chip = el(
            "button",
            {
              type: "button",
              className: "chip",
              "aria-pressed": String(on),
              // Starts with the visible words, so voice control ("click 10 min") finds it.
              "aria-label": `${SHORT_LABELS[minutes]}, ${category.label}: ${reminders.formatMinutes(minutes)}${minutes ? " before" : ""}`,
            },
            [SHORT_LABELS[minutes]]
          );
          chip.addEventListener("click", () => {
            const current = Array.isArray(list) ? list : [];
            const next = on ? current.filter((value) => value !== minutes) : [...current, minutes];
            if (next.length > reminders.MAX_REMINDERS) return showError("Google Calendar allows up to 5 reminders.");
            save({ reminders: { ...preferences.reminders, [category.id]: next } });
          });
          return chip;
        });
        return el("div", { className: "reminder-row" }, [
          el("div", { className: "reminder-name" }, [
            el("span", { className: "dot", style: { background: `var(--cat-${category.id})` } }),
            el("div", {}, [el("strong", {}, [category.label]), summary]),
          ]),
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
        const chip = el(
          "button",
          {
            type: "button",
            role: "radio",
            className: "chip",
            "aria-checked": String(preferences.travel.minutes === minutes),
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
    check(document.querySelector('[aria-label="When you press Add"]'), "data-mode", preferences.addMode);
    renderConnection();
    renderCalendars();
    renderColors();
    $("conflict-toggle").checked = preferences.checkConflicts;
    renderReminders();
    renderTravel();
  }

  document.querySelectorAll("[data-mode]").forEach((button) =>
    button.addEventListener("click", async () => {
      const mode = button.getAttribute("data-mode");
      if (mode === preferences.addMode) return;
      if (mode === "direct" && !account.connected) {
        check(document.querySelector('[aria-label="When you press Add"]'), "data-mode", "direct");
        return connect();
      }
      await save({ addMode: mode });
    })
  );
  $("connect-button").addEventListener("click", connect);
  $("disconnect-button").addEventListener("click", disconnect);
  $("calendar-select").addEventListener("change", () => save({ calendarId: $("calendar-select").value }));
  $("conflict-toggle").addEventListener("change", () => save({ checkConflicts: $("conflict-toggle").checked }));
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
