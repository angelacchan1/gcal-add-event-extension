/**
 * Admin analytics dashboard (the extension's options page).
 *
 * Flow: passcode gate → load records from chrome.storage.local → render.
 * Re-renders live whenever a new event is logged.
 *
 * Five tabs (arrow keys and number keys 1–5 switch; the address remembers the tab):
 *  - Overview: event metrics, daily activity, capture methods, and global user totals
 *  - Users: installs and active users from the usage server (anonymous counts; see
 *    src/lib/usage-reporter.js), read with the admin's Google sign-in
 *  - Calendar: when events happen; choosing a day shows its events
 *  - Breakdown: categories (donut and cards, which filter every tab), weekdays, capture types
 *  - Activity: every event in the filters, by capture type and in either order
 *
 * Everything except Users comes from this browser's own records. Also: theme
 * switch, toasts with Undo, settings (change passcode, usage token, erase
 * data), and a reset for a forgotten passcode (which erases what it protected).
 */
(function (global) {
  "use strict";

  const {
    dom,
    categories,
    analytics,
    analyticsStore,
    adminAuth,
    charts,
    settings,
    categoryMemory,
    fingerprints,
    eventHistory,
    usageReporter,
  } = global.SnapCal;
  const { el } = dom;

  const store = analyticsStore.createAnalyticsStore(chrome.storage.local);
  const auth = adminAuth.createAdminAuth(chrome.storage.local);
  const settingsStore = settings.createSettingsStore(chrome.storage.local);
  const fingerprinter = fingerprints.createFingerprinter(chrome.storage.local);
  const memoryStore = categoryMemory.createCategoryMemoryStore(chrome.storage.local, fingerprinter);
  const addedEvents = eventHistory.createEventHistory(chrome.storage.local, fingerprinter);

  const SESSION_UNLOCK_KEY = "adminUnlocked"; // chrome.storage.session clears when the browser closes
  // Where older versions kept the usage server's admin token. Google sign-in replaced it;
  // resetting still removes one left behind.
  const USAGE_TOKEN_KEY = "usageStatsToken";
  const TABS = ["overview", "users", "calendar", "breakdown", "activity"];
  const RANGE_OPTIONS = [7, 14, 30];
  const THEME_OPTIONS = [
    { value: "system", label: ["Auto"] },
    { value: "light", label: ["Light"] },
    { value: "dark", label: ["Dark"] },
  ];
  const SORT_OPTIONS = [
    { value: "newest", label: ["Newest"] },
    { value: "oldest", label: ["Oldest"] },
  ];
  const TABLE_PAGE_SIZE = 12;
  const UPCOMING_DAYS = 7;
  // While the Users tab is open, its numbers refresh on their own.
  const LIVE_REFRESH_MS = 30_000;
  const SPARK_WEEKS = 8;
  const VERSION_COLORS = ["#4285f4", "#ea4335", "#fbbc04", "#34a853", "#8ab4f8", "#f28b82", "#fdd663", "#81c995"];
  const FAILED_ATTEMPT_DELAY_MS = 600;
  const COUNT_UP_MS = 700;
  const TOAST_MS = 5500;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Colors follow the fixed category palette order, so the split reads the same as other charts.
  const INPUT_TYPE_COLORS = {
    text: "#ea4335",
    screenshot: "var(--cat-fitness)",
    image: "var(--cat-academic)",
    syllabus: "var(--cat-social)",
    "calendar-file": "#8ab4f8",
  };

  const state = {
    tab: "overview",
    range: 14,
    category: "all",
    /** @type {string|null} an event date chosen in the calendar */
    day: null,
    /** "all" or an input type */
    captureType: "all",
    sort: "newest",
    search: "",
    records: [],
    visibleRows: TABLE_PAGE_SIZE,
    theme: "system",
    /** The last totals from the usage server, for the Overview teaser. */
    usersStats: null,
    /** The verified admin (from Google sign-in), for the account button. */
    user: null,
    /** The Users tab's filters (see setUpUsersFilters). */
    usersFilters: { days: 30, users: "all", os: "", version: "" },
  };
  /** Re-syncs the category chips after the category changes elsewhere (set up in setUpFilters). */
  let syncCategoryChips = () => {};
  /** @type {(id: string) => any} element types vary by id */
  const $ = (id) => document.getElementById(id);
  const tooltip = charts.createTooltip($("tooltip"));

  // ---------- Formatting ----------

  const dayFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  const fullDayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const longDayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });
  const monthFormatter = new Intl.DateTimeFormat(undefined, { month: "short" });
  const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  /** @param {string} isoDay YYYY-MM-DD, read as a local date */
  const parseLocalDay = (isoDay) => {
    const [year, month, day] = isoDay.split("-").map(Number);
    return new Date(year, month - 1, day);
  };

  const categoryColor = (id) =>
    `var(--cat-${categories.isValidCategory(id) && !id.startsWith("custom:") ? id : "other"})`;
  const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;
  const percentOf = (part, whole) => (whole === 0 ? 0 : Math.round((part / whole) * 100));

  /** @param {string} isoDay → "today", "yesterday", "3 days ago" */
  function daysAgo(isoDay) {
    const today = new Date();
    const days = Math.round(
      (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - parseLocalDay(isoDay).getTime()) /
        86_400_000
    );
    return relativeFormatter.format(-days, "day");
  }

  const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

  // ---------- Theme ----------

  /** @param {"system"|"light"|"dark"} theme */
  function applyTheme(theme) {
    state.theme = theme;
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }

  // ---------- Feedback: dialogs and toasts ----------

  /**
   * Asks the admin to confirm something that can't be undone.
   * @param {{ title: string, message: string, confirmLabel: string }} options
   * @returns {Promise<boolean>}
   */
  function confirmAction({ title, message, confirmLabel }) {
    const dialog = $("confirm-dialog");
    $("confirm-title").textContent = title;
    $("confirm-message").textContent = message;
    $("confirm-accept").textContent = confirmLabel;
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    });
  }

  /**
   * @param {string} id element id of a message paragraph
   * @param {string} message "" hides it
   * @param {"error"|"success"} kind
   */
  function showMessage(id, message, kind = "error") {
    const node = $(id);
    node.textContent = message;
    node.className = kind === "error" ? "form-error" : "form-success";
    node.hidden = !message;
  }

  /**
   * A short confirmation at the bottom of the screen, optionally with an action like Undo.
   * @param {string} message
   * @param {{ label: string, run: () => unknown }} [action]
   */
  function toast(message, action) {
    const node = el("div", { className: "toast" }, [el("span", {}, [message])]);
    const close = () => {
      node.classList.add("leaving");
      setTimeout(() => node.remove(), reducedMotion.matches ? 0 : 220);
    };
    if (action) {
      const button = el("button", { className: "toast-action", type: "button" }, [action.label]);
      button.addEventListener("click", async () => {
        close();
        await action.run();
      });
      node.append(button);
    }
    $("toasts").append(node);
    setTimeout(close, TOAST_MS);
  }

  // ---------- Admin gate ----------

  async function isUnlocked() {
    const stored = await chrome.storage.session.get(SESSION_UNLOCK_KEY);
    return stored[SESSION_UNLOCK_KEY] === true;
  }

  async function showGate() {
    const isSetup = !(await auth.hasPasscode());
    $("gate-title").textContent = isSetup ? "Create an admin passcode" : "Admin dashboard";
    $("gate-subtitle").textContent = isSetup
      ? "Set this once. You'll need it to open the analytics dashboard."
      : "Enter the admin passcode to view analytics.";
    $("gate-confirm-field").hidden = !isSetup;
    $("gate-passcode").autocomplete = isSetup ? "new-password" : "current-password";
    $("gate-submit").textContent = isSetup ? "Create passcode" : "Unlock";
    $("forgot-button").hidden = isSetup;
    $("gate").hidden = false;
    $("gate-passcode").focus();

    // Without a recovery email, the only safe reset also erases the data the passcode protected.
    $("forgot-button").addEventListener("click", async () => {
      const confirmed = await confirmAction({
        title: "Reset the dashboard?",
        message:
          "This erases the passcode and all analytics recorded in this browser. You can then create a new passcode. This can't be undone.",
        confirmLabel: "Erase and reset",
      });
      if (!confirmed) return;
      await store.clear();
      await addedEvents.clear();
      await chrome.storage.local.remove(USAGE_TOKEN_KEY);
      await auth.clearPasscode();
      location.reload();
    });

    let failedAttempts = 0;
    const showGateError = (message) => {
      $("gate-error").textContent = message;
      $("gate-error").hidden = !message;
    };

    $("gate-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const passcode = $("gate-passcode").value;
      const submit = $("gate-submit");
      submit.disabled = true;
      showGateError("");

      try {
        if (isSetup) {
          const problem = adminAuth.validatePasscode(passcode);
          if (problem) throw new Error(problem);
          if (passcode !== $("gate-confirm").value) throw new Error("The passcodes don't match.");
          await auth.setPasscode(passcode);
        } else if (!(await auth.verifyPasscode(passcode))) {
          failedAttempts += 1;
          // Slow down repeated guesses.
          await new Promise((resolve) => setTimeout(resolve, failedAttempts * FAILED_ATTEMPT_DELAY_MS));
          throw new Error("That passcode isn't right.");
        }
        await chrome.storage.session.set({ [SESSION_UNLOCK_KEY]: true });
        $("gate").hidden = true;
        await showApp();
      } catch (error) {
        showGateError(error.message);
        $("gate-passcode").select();
      } finally {
        submit.disabled = false;
      }
    });
  }

  // ---------- Tabs ----------

  /** @returns {HTMLElement[]} */
  const tabButtons = () =>
    Array.from(document.querySelectorAll('#tabs [role="tab"]')).filter((node) => node instanceof HTMLElement);
  const tabFromHash = () => {
    const name = location.hash.slice(1);
    return TABS.includes(name) ? name : "overview";
  };

  /** Slides the highlight pill under the chosen tab. */
  function movePill() {
    const active = /** @type {HTMLElement|null} */ (document.querySelector('#tabs [aria-selected="true"]'));
    const pill = /** @type {HTMLElement|null} */ (document.querySelector(".tab-pill"));
    if (!active || !pill) return;
    pill.style.width = `${active.offsetWidth}px`;
    pill.style.transform = `translateX(${active.offsetLeft}px)`;
  }

  /** Shows the chosen tab's panel (or the empty state when it needs events that aren't there yet). */
  function updatePanels() {
    const hasData = state.records.length > 0;
    const usesEvents = state.tab !== "users";
    for (const name of TABS) {
      $(`panel-${name}`).hidden = name !== state.tab || (name !== "users" && name !== "overview" && !hasData);
    }
    $("empty").hidden = !usesEvents || hasData || state.tab === "overview";
    $("filterbar").hidden = !usesEvents;
  }

  /**
   * @param {string} name one of TABS
   * @param {{ focus?: boolean, updateHash?: boolean }} [options]
   */
  function selectTab(name, { focus = false, updateHash = true } = {}) {
    const changed = state.tab !== name;
    state.tab = name;
    for (const tab of tabButtons()) {
      const selected = tab.dataset.tab === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
    if (updateHash && location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
    movePill();
    updatePanels();
    tooltip.hide();
    const panel = $(`panel-${name}`);
    // Another tab starts at the top, like another page.
    if (changed) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (changed && !reducedMotion.matches) {
      panel.classList.remove("entering");
      void panel.offsetWidth; // restart the animation
      panel.classList.add("entering");
    }
    if (name === "users" && !state.usersStats) loadUsers();
    scheduleLiveRefresh();
  }

  function setUpTabs() {
    const tabs = tabButtons();
    tabs.forEach((tab, index) => {
      tab.title = `${tab.textContent.trim()} (${index + 1})`;
      tab.addEventListener("click", () => {
        // Morph the old tab into the new one (View Transitions), unless motion is reduced.
        if (reducedMotion.matches || !document.startViewTransition) return selectTab(tab.dataset.tab);
        const transition = document.startViewTransition(() => selectTab(tab.dataset.tab));
        // A quick second click skips this transition, which rejects its promises; that's expected.
        transition.ready.catch(() => {});
        transition.finished.catch(() => {});
      });
      tab.addEventListener("keydown", (event) => {
        const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        selectTab(tabs[(target + tabs.length) % tabs.length].dataset.tab, { focus: true });
      });
    });
    // Number keys 1–5 jump to a tab, unless you're typing or a dialog is open.
    document.addEventListener("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector("dialog[open]")) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < TABS.length) selectTab(TABS[index], { focus: true });
    });
    window.addEventListener("hashchange", () => selectTab(tabFromHash(), { updateHash: false }));
    window.addEventListener("resize", movePill);
    selectTab(tabFromHash(), { updateHash: false });
  }

  // ---------- Filters ----------

  /**
   * Builds a radio group of buttons with arrow-key navigation.
   * @param {HTMLElement} container
   * @param {{ value: any, label: (string|Node)[], className?: string }[]} options
   * @param {() => any} getSelected
   * @param {(value: any) => void} onSelect
   */
  function renderRadioGroup(container, options, getSelected, onSelect) {
    const buttons = options.map((option, index) => {
      const button = el("button", { type: "button", role: "radio", className: option.className ?? "" }, option.label);
      button.addEventListener("click", () => onSelect(option.value));
      button.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (index + step + options.length) % options.length;
        onSelect(options[next].value);
        buttons[next].focus();
      });
      return button;
    });
    const sync = () =>
      buttons.forEach((button, index) => {
        const checked = options[index].value === getSelected();
        button.setAttribute("aria-checked", String(checked));
        button.tabIndex = checked ? 0 : -1;
      });
    container.replaceChildren(...buttons);
    sync();
    return sync;
  }

  function setUpThemeSwitch() {
    const syncTheme = renderRadioGroup(
      $("theme-switch"),
      THEME_OPTIONS,
      () => state.theme,
      async (theme) => {
        applyTheme(theme);
        syncTheme();
        await settingsStore.update({ theme });
      }
    );
  }

  function setUpFilters() {
    const syncRange = renderRadioGroup(
      $("range-filter"),
      RANGE_OPTIONS.map((days) => ({ value: days, label: [`${days} days`] })),
      () => state.range,
      (days) => {
        state.range = days;
        state.day = null;
        state.visibleRows = TABLE_PAGE_SIZE;
        syncRange();
        render();
      }
    );

    const categoryOptions = [
      { value: "all", label: ["All"], className: "chip" },
      ...categories.CATEGORIES.map((category) => ({
        value: category.id,
        className: "chip",
        label: [el("span", { className: "dot", style: { background: categoryColor(category.id) } }), category.label],
      })),
    ];
    syncCategoryChips = renderRadioGroup($("category-filter"), categoryOptions, () => state.category, setCategory);

    const syncCapture = renderRadioGroup(
      $("capture-filter"),
      [
        { value: "all", label: ["All"] },
        ...analytics.INPUT_TYPES.map((type) => ({ value: type, label: [analytics.INPUT_TYPE_LABELS[type]] })),
      ],
      () => state.captureType,
      (type) => {
        state.captureType = type;
        state.visibleRows = TABLE_PAGE_SIZE;
        syncCapture();
        render();
      }
    );
    const syncSort = renderRadioGroup(
      $("sort-order"),
      SORT_OPTIONS,
      () => state.sort,
      (order) => {
        state.sort = order;
        syncSort();
        render();
      }
    );
  }

  /** @param {string} id a category id, or "all" */
  function setCategory(id) {
    state.category = id;
    state.visibleRows = TABLE_PAGE_SIZE;
    syncCategoryChips();
    render();
  }

  /** Toggles a category filter from a chart or card. */
  const toggleCategory = (id) => setCategory(state.category === id ? "all" : id);

  /** @param {string} day */
  function chooseDay(day) {
    state.day = day;
    state.visibleRows = TABLE_PAGE_SIZE;
    render();
  }

  // ---------- Numbers that count up ----------

  const shownValues = new Map();

  /**
   * Animates a number from its last shown value to `target`.
   * @param {HTMLElement} node
   * @param {string} key which figure this is
   * @param {number} target
   */
  function countUp(node, key, target) {
    const from = shownValues.get(key) ?? 0;
    shownValues.set(key, target);
    node.textContent = String(target);
    if (reducedMotion.matches || from === target) return;
    const started = performance.now();
    const step = (time) => {
      const progress = Math.min(1, (time - started) / COUNT_UP_MS);
      const eased = 1 - (1 - progress) ** 3;
      node.textContent = String(Math.round(from + (target - from) * eased));
      if (progress < 1) requestAnimationFrame(step);
    };
    node.textContent = String(from);
    requestAnimationFrame(step);
  }

  // ---------- Overview ----------

  /**
   * @param {{ rangeSummary: any, weekSummary: any, upcomingRecords: EventRecord[],
   *   trends: { weekly: number[], daily: number[], upcoming: number[], topCategory: number[] } }} summaries
   */
  function renderOverview({ rangeSummary, weekSummary, upcomingRecords, trends }) {
    const { thisWeek, lastWeek } = weekSummary;
    const change = lastWeek === 0 ? null : Math.round(((thisWeek - lastWeek) / lastWeek) * 100);
    countUp($("total-number"), "total", rangeSummary.total);
    $("total-foot").textContent =
      `Selected ${state.range}-day period${state.records.some((record) => record.sample) ? " · Includes sample data" : ""}`;
    const top = rangeSummary.topCategory;
    $("overview-headline").textContent =
      rangeSummary.total === 0
        ? `No events in the last ${state.range} days yet.`
        : `${plural(rangeSummary.total, "event")} in the last ${state.range} days${top ? `, mostly ${top.label}` : ""}.` +
          (change === null
            ? ""
            : ` The last 7 days are ${change >= 0 ? "up" : "down"} ${Math.abs(change)}% from the previous 7 days.`);

    /** A stat card; `series` (oldest first) draws a small trend line under it. */
    const metric = (label, value, foot, tab, series = null, color = "#4285f4") => {
      const node = el("button", { className: "metric", type: "button" }, [
        el("p", { className: "kpi-label" }, [label]),
        el("p", { className: "stat-value" }, [String(value)]),
        el("p", { className: "stat-foot" }, [foot]),
      ]);
      if (series && series.some((count) => count > 0)) {
        const line = charts.sparkline(series, color);
        line.setAttribute("class", "sparkline metric-spark");
        node.append(line);
      }
      node.addEventListener("click", () => selectTab(tab));
      return node;
    };
    // Six numbers in all (with "Events added"), so the main trend reads in about five seconds.
    const weekFoot =
      change === null
        ? `${lastWeek} in previous 7 days · trend of ${SPARK_WEEKS} weeks`
        : `${change > 0 ? "+" : ""}${change}% vs previous 7 days (${lastWeek})`;
    $("kpis").replaceChildren(
      metric("Last 7 days", thisWeek, weekFoot, "activity", trends.weekly),
      metric(
        "Daily average",
        (rangeSummary.total / state.range).toFixed(1),
        "Events per day in this period",
        "activity",
        trends.daily,
        "#34a853"
      ),
      metric(
        "Upcoming events",
        upcomingRecords.length,
        "Next 7 days · selected category",
        "calendar",
        trends.upcoming,
        "#fbbc04"
      ),
      metric(
        "Top category",
        rangeSummary.topCategory?.label ?? "—",
        rangeSummary.topCategory ? plural(rangeSummary.topCategory.count, "event") : "No events in this period",
        "breakdown",
        trends.topCategory,
        rangeSummary.topCategory ? categoryColor(rangeSummary.topCategory.id) : "#ea4335"
      ),
      metric("Busiest weekday", rangeSummary.busiestWeekday?.label ?? "—", "By event date in this period", "breakdown")
    );
    $("overview-capture").replaceChildren(
      ...rangeSummary.byInputType.map(({ label, count }) =>
        el("tr", {}, [
          el("td", {}, [label]),
          el("td", {}, [String(count)]),
          el("td", {}, [`${rangeSummary.total ? Math.round((count / rangeSummary.total) * 100) : 0}%`]),
        ])
      )
    );
    renderUsersTeaser();
  }

  /** Global usage totals stay separate from this browser's event activity. */
  function renderUsersTeaser() {
    const stats = state.usersStats;
    const open = el("button", { type: "button", className: "link-button" }, ["View users"]);
    open.addEventListener("click", () => selectTab("users"));
    if (!stats) {
      $("users-teaser").replaceChildren(
        el("div", {}, [
          el("h3", {}, ["User analytics"]),
          el("p", { className: "muted small" }, [
            "Install and active-user counts are unavailable until the usage server is connected.",
          ]),
        ]),
        open
      );
      return;
    }
    const item = (label, value) =>
      el("div", { className: "user-metric" }, [
        el("p", { className: "kpi-label" }, [label]),
        el("p", { className: "stat-value numeric" }, [String(value)]),
      ]);
    $("users-teaser").replaceChildren(
      el("div", { className: "user-metrics" }, [
        item("Total installs", stats.installs),
        item(`New installs · ${stats.filters?.days ?? 30}d`, stats.newInstalls),
        item("Active today · UTC", stats.activeToday),
        item("Active users · 7d", stats.active7),
        item("Active users · 30d", stats.active30),
      ]),
      open
    );
  }

  function renderTrend(rangeSummary) {
    const labelEvery = state.range <= 7 ? 1 : state.range <= 14 ? 2 : 5;
    const lastIndex = rangeSummary.byDay.length - 1;
    charts.renderColumnChart(
      $("trend-chart"),
      rangeSummary.byDay.map(({ day, count }, index) => {
        const date = parseLocalDay(day);
        return {
          label: dayFormatter.format(date),
          axisLabel: (lastIndex - index) % labelEvery === 0 ? dayFormatter.format(date) : "",
          title: fullDayFormatter.format(date),
          value: count,
        };
      }),
      { tooltip, unit: ["event", "events"] }
    );
    const peak = [...rangeSummary.byDay].sort((a, b) => b.count - a.count)[0];
    $("trend-caption").textContent =
      peak && peak.count > 0 ? `Busiest day: ${fullDayFormatter.format(parseLocalDay(peak.day))} (${peak.count})` : "";
  }

  // ---------- Calendar ----------

  /** @param {EventRecord[]} records filtered by range and category */
  function renderCalendar(records) {
    const calendar = analytics.eventCalendar(records, { now: new Date(), days: state.range });
    charts.renderCalendar($("calendar-chart"), calendar, {
      tooltip,
      selectedDay: state.day,
      onSelect: (day) => chooseDay(state.day === day ? null : day),
      formatDay: (day) => {
        const date = parseLocalDay(day);
        return {
          number: String(date.getDate()),
          month: monthFormatter.format(date),
          full: longDayFormatter.format(date),
        };
      },
      weekdayLabels: analytics.WEEKDAYS.map((weekday) => weekday.short),
    });
    $("calendar-outside").textContent =
      calendar.outside > 0 ? `${plural(calendar.outside, "event")} fall outside this view.` : "";
    renderDayDetails(records, calendar);
  }

  /** The panel beside the calendar: the chosen day's events, or a summary. */
  function renderDayDetails(records, calendar) {
    const container = $("calendar-selection");
    if (!state.day) {
      const shown = calendar.weeks.flat();
      const busiest = [...shown].sort((a, b) => b.count - a.count)[0];
      container.replaceChildren(
        el("p", { className: "day-heading" }, ["Choose a day"]),
        el("p", { className: "muted" }, [
          busiest && busiest.count > 0
            ? `The busiest day here is ${longDayFormatter.format(parseLocalDay(busiest.day))}, with ${plural(busiest.count, "event")}.`
            : "No events fall in this view yet.",
        ])
      );
      return;
    }
    const onDay = records.filter((record) => record.eventDate === state.day);
    const showAll = el("button", { type: "button", className: "button primary small" }, ["Show in Activity"]);
    showAll.addEventListener("click", () => selectTab("activity"));
    const clear = el("button", { type: "button", className: "button ghost small" }, ["Clear"]);
    clear.addEventListener("click", () => chooseDay(null));
    container.replaceChildren(
      el("p", { className: "day-heading" }, [longDayFormatter.format(parseLocalDay(state.day))]),
      el("p", { className: "muted" }, [`${plural(onDay.length, "event")} on this day. See them in Activity.`]),
      el(
        "ul",
        { className: "day-events" },
        onDay.map((record) =>
          el("li", {}, [
            el("span", { className: "pill" }, [
              el("span", { className: "dot", style: { background: categoryColor(record.category) } }),
              categories.categoryLabel(record.category),
            ]),
            el("span", { className: "muted small" }, [
              `${analytics.INPUT_TYPE_LABELS[record.inputType] ?? record.inputType} · added ${daysAgo(record.addedOn)}`,
            ]),
          ])
        )
      ),
      el("div", { className: "day-actions" }, [clear, showAll])
    );
  }

  // ---------- Breakdown ----------

  /**
   * @param {ReturnType<typeof analytics.summarize>} rangeSummary
   * @param {ReturnType<typeof analytics.summarize>} categorySummary all categories in the range
   * @param {EventRecord[]} inRange
   */
  function renderBreakdown(rangeSummary, categorySummary, inRange) {
    const slices = categorySummary.byCategory.map((category) => ({
      id: category.id,
      label: category.label,
      value: category.count,
      color: categoryColor(category.id),
    }));
    charts.renderDonut($("category-chart"), slices, {
      selected: state.category,
      onSelect: toggleCategory,
      unit: ["event", "events"],
      totalLabel: `events, last ${state.range} days`,
    });

    // One card per category with a little trend line for its days.
    const days = categorySummary.byDay.map((entry) => entry.day);
    $("category-cards").replaceChildren(
      ...slices.map((slice) => {
        const perDay = days.map(
          (day) => inRange.filter((record) => record.category === slice.id && record.addedOn === day).length
        );
        const selected = state.category === slice.id;
        const card = el(
          "button",
          {
            type: "button",
            className: `card category-card${selected ? " selected" : ""}`,
            "aria-pressed": String(selected),
            "aria-label": `${slice.label}: ${plural(slice.value, "event")}, ${percentOf(slice.value, categorySummary.total)}%. ${
              selected ? "Showing only this category; choose again to show all." : "Show only this category."
            }`,
            style: { "--tone": slice.color },
          },
          [
            el("span", { className: "category-name" }, [
              el("span", { className: "dot", style: { background: slice.color } }),
              slice.label,
            ]),
            el("span", { className: "category-count" }, [String(slice.value)]),
            el("span", { className: "category-percent" }, [`${percentOf(slice.value, categorySummary.total)}%`]),
            charts.sparkline(perDay, slice.color),
          ]
        );
        card.addEventListener("click", () => toggleCategory(slice.id));
        return card;
      })
    );

    const busiest = rangeSummary.busiestWeekday;
    charts.renderColumnChart(
      $("weekday-chart"),
      rangeSummary.byWeekday.map((weekday) => ({
        label: weekday.short,
        title: weekday.label,
        value: weekday.count,
        highlight: busiest?.index === weekday.index,
      })),
      { tooltip, unit: ["event", "events"] }
    );
    $("weekday-caption").textContent = busiest ? `Most events fall on ${busiest.label}s` : "";

    charts.renderSplit(
      $("source-chart"),
      rangeSummary.byInputType.map(({ inputType, label, count }) => ({
        label,
        color: INPUT_TYPE_COLORS[inputType],
        value: count,
      }))
    );
  }

  // ---------- Activity ----------

  /** @param {EventRecord[]} filtered records in range and category */
  function renderRecentTable(filtered) {
    const records = filtered.filter(
      (record) =>
        (!state.day || record.eventDate === state.day) &&
        (state.captureType === "all" || record.inputType === state.captureType) &&
        (!state.search ||
          [
            record.addedOn,
            record.eventDate,
            categories.categoryLabel(record.category),
            analytics.INPUT_TYPE_LABELS[record.inputType],
          ]
            .join(" ")
            .toLowerCase()
            .includes(state.search))
    );
    $("day-filter").hidden = !state.day;
    if (state.day) {
      $("day-filter-text").textContent = `Events on ${longDayFormatter.format(parseLocalDay(state.day))}: ${plural(
        records.length,
        "event"
      )}`;
    }
    const shown = Math.min(state.visibleRows, records.length);
    $("table-foot").hidden = records.length === 0;
    $("table-count").textContent = `Showing ${shown} of ${plural(records.length, "event")}`;
    $("show-more-button").hidden = shown >= records.length;

    // Newest (or oldest) first; records added the same day keep the order they were saved in.
    const direction = state.sort === "oldest" ? -1 : 1;
    const rows = records
      .map((record, position) => ({ record, position }))
      .sort((a, b) => direction * (b.record.addedOn.localeCompare(a.record.addedOn) || b.position - a.position))
      .slice(0, state.visibleRows)
      .map(({ record }) =>
        el("tr", {}, [
          el("td", { className: "title" }, [
            capitalize(daysAgo(record.addedOn)),
            record.sample ? el("span", { className: "tag-sample" }, ["Sample"]) : null,
          ]),
          el("td", {}, [fullDayFormatter.format(parseLocalDay(record.eventDate))]),
          el("td", {}, [
            el("span", { className: "pill" }, [
              el("span", { className: "dot", style: { background: categoryColor(record.category) } }),
              categories.categoryLabel(record.category),
            ]),
          ]),
          el("td", {}, [analytics.INPUT_TYPE_LABELS[record.inputType] ?? record.inputType]),
        ])
      );

    $("recent-table").replaceChildren(
      ...(rows.length > 0
        ? rows
        : [el("tr", { className: "empty-row" }, [el("td", { colSpan: 4 }, ["No events match these filters."])])])
    );
  }

  // ---------- Render ----------

  function render() {
    tooltip.hide(); // the elements it points at are about to be replaced
    updatePanels();
    const hasSamples = state.records.some((record) => record.sample);
    $("sample-button").hidden = hasSamples;
    $("clear-samples-button").hidden = !hasSamples;

    const now = new Date();
    const rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (state.range - 1));
    const todayKey = isoDayOf(now);
    const inRange = state.records.filter(
      (record) => parseLocalDay(record.addedOn) >= rangeStart && record.addedOn <= todayKey
    );
    const matchesCategory = (record) => state.category === "all" || record.category === state.category;

    const filtered = inRange.filter(matchesCategory);
    const rangeSummary = analytics.summarize(filtered, { now, days: state.range });
    const weekSummary = analytics.summarize(state.records.filter(matchesCategory), { now });
    // The category breakdown ignores the category filter so it always compares all categories.
    const categorySummary = analytics.summarize(inRange, { now, days: state.range });

    $("range-caption").textContent =
      state.category === "all"
        ? `Last ${state.range} days`
        : `${categories.categoryLabel(state.category)}, last ${state.range} days`;

    const chosen = state.records.filter(matchesCategory);
    renderOverview({
      rangeSummary,
      weekSummary,
      upcomingRecords: analytics.upcoming(chosen, { now, days: UPCOMING_DAYS }),
      trends: trendsFor(chosen, filtered, rangeSummary, now),
    });
    renderYear(chosen);
    renderTrend(rangeSummary);
    renderCalendar(filtered);
    renderBreakdown(rangeSummary, categorySummary, inRange);
    renderRecentTable(filtered);
  }

  /** Small trend lines for the stat cards. */
  function trendsFor(chosen, filtered, rangeSummary, now) {
    const dayOffset = (offset) => isoDayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const weekly = Array.from({ length: SPARK_WEEKS }, (_, index) => {
      const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - (SPARK_WEEKS - 1 - index) * 7);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      return chosen.filter((record) => record.addedOn >= isoDayOf(start) && record.addedOn < isoDayOf(end)).length;
    });
    const upcoming = Array.from(
      { length: 14 },
      (_, index) => chosen.filter((record) => record.eventDate === dayOffset(index)).length
    );
    const top = rangeSummary.topCategory?.id;
    const topCategory = rangeSummary.byDay.map(
      ({ day }) => filtered.filter((record) => record.addedOn === day && record.category === top).length
    );
    return { weekly, daily: rangeSummary.byDay.map(({ count }) => count), upcoming, topCategory };
  }

  /** @param {Date} date */
  const isoDayOf = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  /** The year at a glance (sample events included, so the demo data shows up too). */
  function renderYear(chosen) {
    const grid = globalThis.SnapCal.heatmap.yearGrid(chosen.map((record) => ({ addedOn: record.addedOn })));
    charts.renderHeatmap($("admin-heatmap"), grid, {
      tooltip,
      unit: ["event", "events"],
      formatDay: (day) => fullDayFormatter.format(parseLocalDay(day)),
    });
    $("year-caption").textContent =
      `${plural(grid.total, "event")} on ${plural(grid.activeDays, "day")} in the last year`;
  }

  // ---------- Users (usage server) ----------

  const shortDayFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  const fullUtcDayFormatter = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  /**
   * @param {string} message
   * @param {Array<Node|string>} [extra]
   */
  function showUsersStatus(message, extra = []) {
    $("users-status").replaceChildren(message, ...extra);
    $("users-status").hidden = !message;
  }

  /** A button that signs in with Google, then loads the user counts again. */
  function signInButton() {
    const button = el("button", { className: "link-button", type: "button" }, ["Sign in with Google"]);
    button.addEventListener("click", async () => {
      try {
        await globalThis.SnapCal.googleAuth.signIn();
        await loadUsers();
      } catch (error) {
        showUsersStatus(error.message);
      }
    });
    return button;
  }

  async function readUsageToken() {
    return (await globalThis.SnapCal.googleAuth.session())?.token ?? "";
  }

  let liveTimer = 0;
  /** Refreshes the Users tab every 30 seconds while it's open and the page is visible. */
  function scheduleLiveRefresh() {
    clearTimeout(liveTimer);
    if (state.tab !== "users") return;
    liveTimer = window.setTimeout(async () => {
      if (state.tab === "users" && document.visibilityState === "visible" && state.usersStats) {
        try {
          const server = globalThis.SnapCal.authConfig.SERVER;
          state.usersStats = await usageReporter.fetchStats(server, await readUsageToken(), {
            filters: state.usersFilters,
          });
          renderUsers(state.usersStats);
          renderUsersTeaser();
        } catch {
          // A failed refresh keeps the last numbers; the next one tries again.
        }
      }
      scheduleLiveRefresh();
    }, LIVE_REFRESH_MS);
  }

  /** Loads the user counts from the usage server, or explains what's missing. */
  async function loadUsers() {
    const server = globalThis.SnapCal.authConfig.SERVER;
    $("users-refresh").hidden = !server;
    if (!server) {
      $("users-body").hidden = true;
      showUsersStatus(
        "Not set up yet. Follow “Counting users” in the README to create the usage server, then reload the extension."
      );
      return;
    }
    const token = await readUsageToken();
    showUsersStatus("Loading…");
    $("users-body").setAttribute("aria-busy", "true");
    try {
      state.usersStats = await usageReporter.fetchStats(server, token, { filters: state.usersFilters });
      renderUsers(state.usersStats);
      renderUsersTeaser();
      showUsersStatus("");
    } catch (error) {
      $("users-body").hidden = true;
      showUsersStatus(`${error.message} `, error.needsSignIn ? [signInButton()] : []);
    } finally {
      $("users-body").setAttribute("aria-busy", "false");
    }
  }

  // ---------- Users: product analytics ----------

  const RANGE_CHOICES = [
    { value: 7, label: ["7 days"] },
    { value: 30, label: ["30 days"] },
    { value: 90, label: ["90 days"] },
  ];
  const USER_TYPES = [
    { value: "all", label: ["All"] },
    { value: "new", label: ["New"] },
    { value: "returning", label: ["Returning"] },
  ];

  /** The Users filters: period, new or returning users, device, and version. Changing one reloads. */
  function setUpUsersFilters() {
    const reload = () => {
      state.usersStats = null;
      loadUsers();
    };
    const syncRange = renderRadioGroup(
      $("users-range"),
      RANGE_CHOICES,
      () => state.usersFilters.days,
      (days) => {
        state.usersFilters.days = days;
        syncRange();
        reload();
      }
    );
    const syncType = renderRadioGroup(
      $("users-type"),
      USER_TYPES,
      () => state.usersFilters.users,
      (users) => {
        state.usersFilters.users = users;
        syncType();
        reload();
      }
    );
    $("users-os").addEventListener("change", () => {
      state.usersFilters.os = $("users-os").value;
      reload();
    });
    $("users-version").addEventListener("change", () => {
      state.usersFilters.version = $("users-version").value;
      reload();
    });
  }

  /** Fills a filter menu with "All" plus the choices the server saw, keeping the current pick. */
  function fillSelect(select, choices, labelFor, current) {
    select.replaceChildren(
      el("option", { value: "" }, ["All"]),
      ...choices.map((choice) => el("option", { value: choice }, [labelFor(choice)]))
    );
    select.value = choices.includes(current) ? current : "";
  }

  /** Horizontal bars with a label, a share, and a count. */
  function renderBars(container, rows, emptyText) {
    container.replaceChildren(
      ...(rows.length
        ? rows.map((row, index) =>
            el("div", { className: "bar-row" }, [
              el("span", { className: "bar-label" }, [row.label]),
              el("span", { className: "bar-track", "aria-hidden": "true" }, [
                el("span", {
                  className: "bar-fill",
                  style: { width: `${row.share}%`, "--delay": `${index * 60}ms`, background: row.color ?? "" },
                }),
              ]),
              el("span", { className: "bar-value" }, [`${row.share}%`, el("small", {}, [` · ${row.users}`])]),
            ])
          )
        : [el("p", { className: "muted small" }, [emptyText])])
    );
  }

  /** Weekly cohorts as a grid: each row is an install week, each cell the share active that week. */
  function renderRetention(retention) {
    const weeks = Math.max(0, ...retention.cohorts.map((cohort) => cohort.weeks.length));
    if (!retention.cohorts.length) {
      $("retention-grid").replaceChildren(
        el("p", { className: "muted small" }, ["No installs in the last 8 weeks yet."])
      );
      return;
    }
    const weekFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
    const head = el("tr", {}, [
      el("th", { scope: "col" }, ["Installed"]),
      el("th", { scope: "col" }, ["People"]),
      ...Array.from({ length: weeks }, (_, week) => el("th", { scope: "col" }, [`W${week}`])),
    ]);
    const rows = retention.cohorts.map((cohort) =>
      el("tr", {}, [
        el("th", { scope: "row" }, [`Week of ${weekFormat.format(new Date(`${cohort.start}T00:00:00Z`))}`]),
        el("td", { className: "cohort-size" }, [String(cohort.size)]),
        ...cohort.weeks.map((value) =>
          value === null
            ? el("td", { className: "cell-future", "aria-label": "Not yet" }, [""])
            : el(
                "td",
                {
                  className: value > 55 ? "cell strong" : "cell",
                  style: { background: `rgba(66, 133, 244, ${(0.06 + (value / 100) * 0.86).toFixed(2)})` },
                },
                [`${value}%`]
              )
        ),
      ])
    );
    $("retention-grid").replaceChildren(
      el("table", { className: "retention-table" }, [el("thead", {}, [head]), el("tbody", {}, rows)])
    );
  }

  /** The onboarding funnel: each step's bar, share of installs, and drop from the step before. */
  function renderFunnel(steps) {
    $("funnel").replaceChildren(
      ...(steps.length
        ? steps.map((step, index) =>
            el("li", { className: "funnel-step" }, [
              el("div", { className: "funnel-text" }, [
                el("span", {}, [step.label]),
                el("strong", {}, [`${step.share}%`, el("small", {}, [` · ${step.users}`])]),
              ]),
              el("span", { className: "funnel-track", "aria-hidden": "true" }, [
                el("span", {
                  className: "funnel-fill",
                  style: { width: `${step.share}%`, "--delay": `${index * 90}ms` },
                }),
              ]),
              step.drop ? el("span", { className: "funnel-drop" }, [`−${step.drop}% from the step before`]) : null,
            ])
          )
        : [el("p", { className: "muted small" }, ["Shows up after the database update."])])
    );
  }

  function renderVersions(stats) {
    // One bar split by version, like a storage meter: who's on which release.
    const versionTotal = stats.versions.reduce((sum, entry) => sum + entry.users, 0);
    $("versions-stack").setAttribute(
      "aria-label",
      stats.versions.map(({ version, users }) => `Version ${version}: ${percentOf(users, versionTotal)}%`).join(", ") ||
        "No versions in use"
    );
    $("versions-stack").replaceChildren(
      ...stats.versions.map(({ version, users }, index) => {
        const part = el("span", {
          className: "version-part",
          style: {
            flex: String(users),
            background: VERSION_COLORS[index % VERSION_COLORS.length],
            "--delay": `${index * 80}ms`,
          },
        });
        part.addEventListener("mouseenter", () =>
          tooltip.show(part, `Version ${version}`, `${plural(users, "user")} · ${percentOf(users, versionTotal)}%`)
        );
        part.addEventListener("mouseleave", tooltip.hide);
        return part;
      })
    );
    const mostUsers = Math.max(1, ...stats.versions.map((entry) => entry.users));
    $("versions-list").replaceChildren(
      ...(stats.versions.length > 0
        ? stats.versions.map(({ version, users }, index) =>
            el("div", { className: "version-row" }, [
              el("span", { className: "version-name" }, [
                el("span", { className: "dot", style: { background: VERSION_COLORS[index % VERSION_COLORS.length] } }),
                `Version ${version}`,
              ]),
              el("span", { className: "version-bar", "aria-hidden": "true" }, [
                el("span", { style: { width: `${(users / mostUsers) * 100}%` } }),
              ]),
              el("span", { className: "version-count" }, [plural(users, "user")]),
            ])
          )
        : [el("p", { className: "muted" }, ["No one has used it in this period."])])
    );
  }

  /**
   * The Users tab: headline, alerts, six key numbers, and the charts, for the chosen filters.
   * @param {any} stats from usageReporter.fetchStats
   */
  function renderUsers(stats) {
    const insights = globalThis.SnapCal.productInsights;
    $("users-body").hidden = false;
    $("users-headline").textContent = insights.headline(stats);
    $("users-alerts").replaceChildren(
      ...insights.alerts(stats).map((alert) => el("li", { className: `analytics-alert ${alert.level}` }, [alert.text]))
    );

    $("user-kpis").replaceChildren(
      ...insights.kpis(stats).map((tile) => {
        const value = el("p", { className: "kpi-value numeric" }, [tile.value]);
        const numeric = Number(tile.value);
        if (Number.isInteger(numeric)) countUp(value, `kpi-${tile.id}`, numeric);
        const card = el("div", { className: "analytics-kpi", "data-kpi": tile.id }, [
          el("p", { className: "kpi-label" }, [
            tile.id === "dau" ? el("span", { className: "live-dot", "aria-hidden": "true" }) : null,
            tile.label,
          ]),
          value,
          el("p", { className: "kpi-foot" }, [tile.foot]),
        ]);
        if (tile.series && tile.series.some((count) => count > 0)) {
          const line = charts.sparkline(tile.series, "#4285f4");
          line.setAttribute("class", "sparkline metric-spark");
          card.append(line);
        }
        return card;
      })
    );

    const lastIndex = stats.byDay.length - 1;
    const labelEvery = stats.byDay.length <= 7 ? 1 : stats.byDay.length <= 30 ? 7 : 14;
    charts.renderColumnChart(
      $("users-chart"),
      stats.byDay.map(({ day, users }, index) => {
        const date = new Date(`${day}T00:00:00Z`);
        return {
          label: shortDayFormatter.format(date),
          axisLabel: (lastIndex - index) % labelEvery === 0 ? shortDayFormatter.format(date) : "",
          title: fullUtcDayFormatter.format(date),
          value: users,
        };
      }),
      { tooltip, unit: ["user", "users"] }
    );

    renderBars(
      $("feature-adoption"),
      insights.adoption(stats),
      stats.needsUpdate ? "Shows up after the database update." : "No feature use in this period yet."
    );
    renderRetention(stats.retention ?? { cohorts: [] });
    renderFunnel(insights.funnelSteps(stats));
    const deviceTotal = (stats.platforms ?? []).reduce((sum, entry) => sum + entry.users, 0);
    renderBars(
      $("platforms"),
      (stats.platforms ?? []).map((entry) => ({
        label: insights.PLATFORM_LABELS[entry.os] ?? entry.os,
        users: entry.users,
        share: percentOf(entry.users, deviceTotal),
      })),
      stats.needsUpdate ? "Shows up after the database update." : "No devices seen in this period yet."
    );
    renderVersions(stats);

    fillSelect(
      $("users-os"),
      stats.options?.platforms ?? [],
      (os) => insights.PLATFORM_LABELS[os] ?? os,
      state.usersFilters.os
    );
    fillSelect(
      $("users-version"),
      stats.options?.versions ?? [],
      (version) => `Version ${version}`,
      state.usersFilters.version
    );
    $("users-os").disabled = Boolean(stats.needsUpdate);
  }

  // ---------- Actions ----------

  async function reloadRecords() {
    $("app").setAttribute("aria-busy", "true");
    try {
      state.records = await store.getRecords();
      render();
    } finally {
      $("app").setAttribute("aria-busy", "false");
    }
  }

  function downloadCsv() {
    const blob = new Blob([analytics.toCsv(state.records)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = el("a", {
      href: url,
      download: `gcal-add-event-analytics-${new Date().toISOString().slice(0, 10)}.csv`,
    });
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast(`Downloaded ${plural(state.records.length, "event")} as a CSV file.`);
  }

  async function loadSamples() {
    const samples = analytics.buildSampleRecords();
    await store.addRecords(samples);
    toast(`Added ${plural(samples.length, "sample event")}.`, {
      label: "Undo",
      run: () => store.removeWhere((record) => record.sample === true),
    });
  }

  /** Removes the sample events, with Undo. */
  async function removeSamples() {
    const removed = state.records.filter((record) => record.sample);
    await store.removeWhere((record) => record.sample === true);
    toast(`Removed ${plural(removed.length, "sample event")}.`, {
      label: "Undo",
      run: () => store.addRecords(removed),
    });
  }

  function setUpSettingsDialog() {
    const dialog = $("settings-dialog");
    const passcodeFields = ["current-passcode", "new-passcode", "confirm-passcode"];

    async function showLearnedSummary() {
      const count = await memoryStore.wordCount();
      $("learned-summary").textContent =
        count === 0
          ? "Nothing learned yet. When you change a suggested category, similar events get your choice next time."
          : `Remembers ${plural(count, "word")} from category corrections in this browser.`;
      $("forget-learned-button").disabled = count === 0;
    }

    $("settings-button").addEventListener("click", () => {
      passcodeFields.forEach((id) => ($(id).value = ""));
      showMessage("passcode-message", "");
      showLearnedSummary();
      dialog.showModal();
      $("current-passcode").focus();
    });
    $("settings-close").addEventListener("click", () => dialog.close());
    $("forget-learned-button").addEventListener("click", async () => {
      await memoryStore.clear();
      await showLearnedSummary();
      toast("Forgot the learned categories.");
    });

    $("passcode-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const [current, next, confirmation] = passcodeFields.map((id) => $(id).value);
      $("passcode-submit").disabled = true;
      showMessage("passcode-message", "");
      try {
        const problem = adminAuth.validatePasscode(next);
        if (problem) throw new Error(problem);
        if (next !== confirmation) throw new Error("The new passcodes don't match.");
        await auth.changePasscode(current, next);
        passcodeFields.forEach((id) => ($(id).value = ""));
        showMessage("passcode-message", "Passcode changed.", "success");
      } catch (error) {
        showMessage("passcode-message", error.message);
      } finally {
        $("passcode-submit").disabled = false;
      }
    });

    $("erase-button").addEventListener("click", async () => {
      const confirmed = await confirmAction({
        title: "Erase all analytics?",
        message: `This deletes ${plural(state.records.length, "recorded event")} in this browser. This can't be undone.`,
        confirmLabel: "Erase everything",
      });
      if (!confirmed) return;
      await store.clear();
      await addedEvents.clear();
      dialog.close();
      toast("Erased all analytics in this browser.");
    });
  }

  /** One options button instead of a row of controls: theme, dashboard settings, and lock live in its panel. */
  function setUpAccountPanel() {
    const { popover } = globalThis.SnapCal;
    popover.attach($("account-button"), $("account-panel"));
    popover.attach($("more-button"), $("more-panel"));
    const user = state.user;
    const name = user?.name || user?.email || "Admin";
    $("account-name").textContent = name;
    $("account-email").textContent = user?.email && user.email !== name ? user.email : "";
  }

  async function showApp() {
    $("app").hidden = false;
    const content = /** @type {HTMLElement} */ (document.querySelector(".content"));
    content.classList.add("first-paint");
    setTimeout(() => content.classList.remove("first-paint"), 1200);
    setUpThemeSwitch();
    setUpAccountPanel();
    setUpFilters();
    setUpUsersFilters();
    setUpSettingsDialog();
    setUpTabs();
    $("compact-toggle").addEventListener("change", (event) => {
      document.body.classList.toggle("compact", /** @type {HTMLInputElement} */ (event.target).checked);
      movePill();
    });
    $("activity-search").addEventListener("input", (event) => {
      state.search = /** @type {HTMLInputElement} */ (event.target).value.trim().toLowerCase();
      state.visibleRows = TABLE_PAGE_SIZE;
      render();
    });
    $("reset-filters").addEventListener("click", () => {
      state.range = 14;
      state.category = "all";
      state.day = null;
      state.captureType = "all";
      state.sort = "newest";
      state.search = "";
      state.visibleRows = TABLE_PAGE_SIZE;
      $("activity-search").value = "";
      setUpFilters();
      render();
    });

    $("day-filter-clear").addEventListener("click", () => chooseDay(null));
    $("users-refresh").addEventListener("click", loadUsers);
    $("show-more-button").addEventListener("click", () => {
      state.visibleRows += TABLE_PAGE_SIZE;
      render();
    });
    $("sample-button").addEventListener("click", loadSamples);
    $("empty-sample-button").addEventListener("click", loadSamples);
    $("clear-samples-button").addEventListener("click", removeSamples);
    $("export-button").addEventListener("click", downloadCsv);
    $("lock-button").addEventListener("click", async () => {
      await globalThis.SnapCal.googleAuth.signOut();
      await chrome.storage.session.remove(SESSION_UNLOCK_KEY);
      location.reload();
    });

    // Live updates: any change to the records (new event, samples, clearing) re-renders.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "session" && changes.googleDashboardSession && !changes.googleDashboardSession.newValue) {
        $("app").hidden = true;
        $("gate").hidden = true;
        location.reload();
      }
      if (area === "local" && changes[analyticsStore.STORAGE_KEY]) reloadRecords();
    });
    window.addEventListener("scroll", tooltip.hide, { passive: true });

    await reloadRecords();
    // Users load in the background so the Overview teaser can show them.
    if (globalThis.SnapCal.authConfig.SERVER) loadUsers();
    else renderUsersTeaser();
    movePill();
  }

  async function init() {
    try {
      applyTheme((await settingsStore.get()).theme);
      state.user = await globalThis.SnapCal.requireLogin("admin");
      if (await isUnlocked()) await showApp();
      else await showGate();
    } catch (error) {
      console.error("[GCal Add Event Analytics]", error);
      document.body.replaceChildren(
        el("p", { className: "form-error", style: { margin: "24px" } }, [
          `Couldn't load the dashboard: ${error.message}`,
        ])
      );
    }
  }

  init();
})(globalThis);
