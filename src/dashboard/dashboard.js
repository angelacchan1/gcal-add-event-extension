/**
 * Admin analytics dashboard (the extension's options page).
 *
 * Flow: passcode gate → load records from chrome.storage.local → render.
 * Re-renders live whenever a new event is logged.
 *
 * Five tabs (arrow keys and number keys 1–5 switch; the address remembers the tab):
 *  - Overview: events added, stat orbs, the adding streak, what's coming up, and highlights
 *  - Users: installs and active users from the usage server (anonymous counts; see
 *    src/lib/usage-reporter.js), read with the admin token saved in Settings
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
    usageConfig,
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
  // The usage server's admin token (its STATS_TOKEN), kept only in this browser.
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
  const STREAK_DOTS = 14;
  const UPCOMING_DAYS = 7;
  const MAX_UPCOMING = 5;
  const MAX_HIGHLIGHTS = 4;
  const FAILED_ATTEMPT_DELAY_MS = 600;
  const COUNT_UP_MS = 700;
  const TOAST_MS = 5500;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Colors follow the fixed category palette order, so the split reads the same as other charts.
  const INPUT_TYPE_COLORS = {
    text: "var(--cat-before-lunch)",
    screenshot: "var(--cat-fitness)",
    image: "var(--cat-academic)",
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
    records: [],
    visibleRows: TABLE_PAGE_SIZE,
    theme: "system",
    /** The last totals from the usage server, for the Overview teaser. */
    usersStats: null,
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
  const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });
  const monthFormatter = new Intl.DateTimeFormat(undefined, { month: "short" });
  const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  /** @param {string} isoDay YYYY-MM-DD, read as a local date */
  const parseLocalDay = (isoDay) => {
    const [year, month, day] = isoDay.split("-").map(Number);
    return new Date(year, month - 1, day);
  };
  /** @param {Date} date */
  const localIsoDay = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  const categoryColor = (id) => `var(--cat-${categories.isValidCategory(id) ? id : "other"})`;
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
          "This erases the passcode, all analytics recorded in this browser, and the saved usage server token. You can then create a new passcode. This can't be undone.",
        confirmLabel: "Erase and reset",
      });
      if (!confirmed) return;
      await store.clear();
      await addedEvents.clear();
      // The token would show the usage counts to whoever reset the passcode, so it goes too.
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
    for (const name of TABS) $(`panel-${name}`).hidden = name !== state.tab || (name !== "users" && !hasData);
    $("empty").hidden = !usesEvents || hasData;
    $("filterbar").hidden = !usesEvents || !hasData;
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
    if (changed && !reducedMotion.matches) {
      panel.classList.remove("entering");
      void panel.offsetWidth; // restart the animation
      panel.classList.add("entering");
    }
    if (name === "users" && !state.usersStats) loadUsers();
  }

  function setUpTabs() {
    const tabs = tabButtons();
    tabs.forEach((tab, index) => {
      tab.title = `${tab.textContent.trim()} (${index + 1})`;
      tab.addEventListener("click", () => selectTab(tab.dataset.tab));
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
   * A stat "orb" card. Clicking it opens the tab with the details.
   * @param {{ label: string, value?: string, count?: number, foot: Array<Node|string>, tone: string, icon: string, tab: string }} options
   */
  function orbCard({ label, value, count, foot, tone, icon, tab }) {
    const valueNode = el("p", { className: `stat-value${count === undefined ? "" : " numeric"}` }, [
      value ?? String(count),
    ]);
    if (count !== undefined) countUp(valueNode, label, count);
    const card = el(
      "button",
      { type: "button", className: "card orb-card", "aria-label": `${label}: ${value ?? count}. Open ${tab}.` },
      [
        el("span", { className: `orb orb-${tone}`, "aria-hidden": "true" }, [dom.svgIcon(icon)]),
        el("p", { className: "kpi-label" }, [label]),
        valueNode,
        el("p", { className: "stat-foot" }, foot),
      ]
    );
    card.addEventListener("click", () => selectTab(tab));
    return card;
  }

  const ICONS = {
    week: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="4"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    tag: '<svg viewBox="0 0 24 24"><path d="M20 12 12 20 4 12V4h8z"/><circle cx="8.5" cy="8.5" r="1.5"/></svg>',
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    users:
      '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/></svg>',
  };

  function renderOverview({ rangeSummary, weekSummary, upcomingRecords, streak }) {
    const { thisWeek, lastWeek } = weekSummary;
    const change = lastWeek === 0 ? null : Math.round(((thisWeek - lastWeek) / lastWeek) * 100);
    const busiest = rangeSummary.busiestWeekday;
    const top = rangeSummary.topCategory;

    countUp($("total-number"), "total", rangeSummary.total);
    $("total-foot").replaceChildren(
      change === null
        ? el("span", { className: "delta" }, ["New this week"])
        : el("span", { className: `delta ${change >= 0 ? "up" : "down"}` }, [
            `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}% this week`,
          ]),
      ` ${plural(rangeSummary.total, "event")} in the last ${state.range} days`
    );

    $("kpis").replaceChildren(
      orbCard({
        label: "This week",
        count: thisWeek,
        foot: [`${lastWeek} the week before`],
        tone: "violet",
        icon: ICONS.week,
        tab: "activity",
      }),
      orbCard({
        label: "Top category",
        value: top?.label ?? "—",
        foot: top
          ? [
              el("span", { className: "dot", style: { background: categoryColor(top.id) } }),
              ` ${plural(top.count, "event")}`,
            ]
          : ["no events yet"],
        tone: "pink",
        icon: ICONS.tag,
        tab: "breakdown",
      }),
      orbCard({
        label: "Busiest day",
        value: busiest?.label ?? "—",
        foot: busiest ? [`${plural(busiest.count, "event")} fall on ${busiest.label}s`] : ["no events yet"],
        tone: "sky",
        icon: ICONS.sun,
        tab: "breakdown",
      })
    );

    renderStreak(streak);
    renderUpcoming(upcomingRecords);
    renderHighlights(buildHighlights({ rangeSummary, weekSummary, upcomingCount: upcomingRecords.length }));
    renderUsersTeaser();
  }

  /** @param {{ current: number, best: number, addedToday: boolean }} streak */
  function renderStreak(streak) {
    countUp($("streak-number"), "streak", streak.current);
    document.querySelector(".streak-unit").textContent = streak.current === 1 ? "day" : "days";
    const addedDays = new Set(state.records.map((record) => record.addedOn));
    const today = new Date();
    $("streak-days").replaceChildren(
      ...Array.from({ length: STREAK_DOTS }, (_, index) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (STREAK_DOTS - 1 - index));
        const key = localIsoDay(date);
        const added = addedDays.has(key);
        const isToday = index === STREAK_DOTS - 1;
        return el(
          "li",
          {
            className: `streak-dot${added ? " added" : ""}${isToday ? " today" : ""}`,
            title: `${fullDayFormatter.format(date)}: ${added ? "events added" : "nothing added"}`,
          },
          [
            el("span", { className: "visually-hidden" }, [
              `${fullDayFormatter.format(date)}: ${added ? "added" : "none"}`,
            ]),
          ]
        );
      })
    );
    $("streak-note").textContent =
      streak.current === 0
        ? "Add an event today to start a streak."
        : streak.addedToday
          ? `Today counts. Best streak: ${plural(streak.best, "day")}.`
          : `Add an event today to keep it going. Best: ${plural(streak.best, "day")}.`;
  }

  /** @param {EventRecord[]} records events in the next week, soonest first */
  function renderUpcoming(records) {
    const items = records.slice(0, MAX_UPCOMING).map((record) => {
      const date = parseLocalDay(record.eventDate);
      const button = el("button", { type: "button", className: "upcoming-item" }, [
        el("span", { className: "date-badge", "aria-hidden": "true" }, [
          el("span", { className: "date-badge-day" }, [String(date.getDate())]),
          el("span", { className: "date-badge-weekday" }, [weekdayFormatter.format(date)]),
        ]),
        el("span", { className: "upcoming-text" }, [
          el("span", { className: "upcoming-title" }, [
            el("span", { className: "dot", style: { background: categoryColor(record.category) } }),
            categories.categoryLabel(record.category),
          ]),
          el("span", { className: "muted small" }, [
            `${fullDayFormatter.format(date)} · ${analytics.INPUT_TYPE_LABELS[record.inputType] ?? record.inputType}`,
          ]),
        ]),
      ]);
      button.addEventListener("click", () => {
        chooseDay(record.eventDate);
        selectTab("calendar");
      });
      return el("li", {}, [button]);
    });
    if (records.length > MAX_UPCOMING) {
      items.push(el("li", { className: "muted small upcoming-more" }, [`and ${records.length - MAX_UPCOMING} more`]));
    }
    $("upcoming-list").replaceChildren(
      ...(items.length > 0 ? items : [el("li", { className: "muted" }, ["Nothing coming up in the next week."])])
    );
  }

  /**
   * Plain-language facts from the numbers on screen.
   * @returns {Array<{ text: string, tone: string, tab: string }>}
   */
  function buildHighlights({ rangeSummary, weekSummary, upcomingCount }) {
    const items = [];
    const { thisWeek, lastWeek } = weekSummary;
    if (thisWeek > 0 || lastWeek > 0) {
      const trend =
        thisWeek > lastWeek
          ? `up from ${lastWeek}`
          : thisWeek < lastWeek
            ? `down from ${lastWeek}`
            : "same as last week";
      items.push({ text: `${plural(thisWeek, "event")} added this week, ${trend}.`, tone: "violet", tab: "activity" });
    }
    const top = rangeSummary.topCategory;
    if (top) {
      items.push({
        text: `${top.label} leads with ${percentOf(top.count, rangeSummary.total)}% of events.`,
        tone: "pink",
        tab: "breakdown",
      });
    }
    const busiest = rangeSummary.busiestWeekday;
    if (busiest) items.push({ text: `${busiest.label} is the busiest day for events.`, tone: "sky", tab: "breakdown" });
    if (upcomingCount > 0) {
      items.push({
        text: `${plural(upcomingCount, "event")} coming up in the next ${UPCOMING_DAYS} days.`,
        tone: "amber",
        tab: "calendar",
      });
    }
    const topCapture = [...rangeSummary.byInputType].sort((a, b) => b.count - a.count)[0];
    if (topCapture && topCapture.count > 0) {
      items.push({
        text: `${capitalize(topCapture.label.toLowerCase())} is how most events were captured (${percentOf(
          topCapture.count,
          rangeSummary.total
        )}%).`,
        tone: "emerald",
        tab: "breakdown",
      });
    }
    return items.slice(0, MAX_HIGHLIGHTS);
  }

  /** @param {Array<{ text: string, tone: string, tab: string }>} items */
  function renderHighlights(items) {
    $("highlights").replaceChildren(
      ...items.map((item) => {
        const button = el("button", { type: "button", className: "highlight" }, [
          el("span", { className: `highlight-dot tone-${item.tone}`, "aria-hidden": "true" }),
          el("span", {}, [item.text]),
          el("span", { className: "highlight-arrow", "aria-hidden": "true" }, ["→"]),
        ]);
        button.addEventListener("click", () => selectTab(item.tab));
        return el("li", {}, [button]);
      })
    );
  }

  /** The Users tab, summed up on the Overview. */
  function renderUsersTeaser() {
    const stats = state.usersStats;
    const open = el("button", { type: "button", className: "button secondary small" }, [
      stats ? "Open Users" : "Set up",
    ]);
    open.addEventListener("click", () => selectTab("users"));
    $("users-teaser").replaceChildren(
      el("span", { className: "orb orb-emerald", "aria-hidden": "true" }, [dom.svgIcon(ICONS.users)]),
      el("p", { className: "kpi-label" }, ["Users"]),
      stats
        ? el("p", { className: "stat-value numeric" }, [String(stats.active7)])
        : el("p", { className: "stat-value" }, ["Not counted yet"]),
      el("p", { className: "stat-foot" }, [
        stats
          ? `active in the last 7 days, of ${plural(stats.installs, "install")}`
          : "Count installs and active users with the usage server.",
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
        (state.captureType === "all" || record.inputType === state.captureType)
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
    const hasData = state.records.length > 0;
    const hasSamples = state.records.some((record) => record.sample);
    $("sample-button").hidden = hasSamples;
    $("clear-samples-button").hidden = !hasSamples;
    if (!hasData) {
      renderUsersTeaser();
      return;
    }

    const now = new Date();
    const rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (state.range - 1));
    const inRange = state.records.filter((record) => parseLocalDay(record.addedOn) >= rangeStart);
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

    renderOverview({
      rangeSummary,
      weekSummary,
      upcomingRecords: analytics.upcoming(state.records.filter(matchesCategory), { now, days: UPCOMING_DAYS }),
      streak: analytics.streaks(state.records, { now }),
    });
    renderTrend(rangeSummary);
    renderCalendar(filtered);
    renderBreakdown(rangeSummary, categorySummary, inRange);
    renderRecentTable(filtered);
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

  async function readUsageToken() {
    const stored = await chrome.storage.local.get(USAGE_TOKEN_KEY);
    return typeof stored[USAGE_TOKEN_KEY] === "string" ? stored[USAGE_TOKEN_KEY] : "";
  }

  /** Loads the user counts from the usage server, or explains what's missing. */
  async function loadUsers() {
    const server = usageConfig.USAGE_SERVER;
    $("users-refresh").hidden = !server;
    if (!server) {
      $("users-body").hidden = true;
      showUsersStatus(
        "Not set up yet. Follow “Counting users” in the README to create the usage server, then reload the extension."
      );
      return;
    }
    const token = await readUsageToken();
    if (!token) {
      $("users-body").hidden = true;
      const openSettings = el("button", { className: "link-button", type: "button" }, ["Open Settings"]);
      openSettings.addEventListener("click", () => $("settings-button").click());
      showUsersStatus("Add the usage server's admin token in Settings to see the numbers. ", [openSettings]);
      return;
    }
    showUsersStatus("Loading…");
    try {
      state.usersStats = await usageReporter.fetchStats(server, token);
      renderUsers(state.usersStats);
      renderUsersTeaser();
      showUsersStatus("");
    } catch (error) {
      $("users-body").hidden = true;
      showUsersStatus(error.message);
    }
  }

  /**
   * @param {{ installs: number, newInstalls: number, activeToday: number, active7: number, active30: number,
   *   byDay: Array<{ day: string, users: number }>, versions: Array<{ version: string, users: number }> }} stats
   */
  function renderUsers(stats) {
    $("users-body").hidden = false;
    countUp($("installs-number"), "installs", stats.installs);
    $("installs-foot").textContent =
      stats.newInstalls > 0 ? `${plural(stats.newInstalls, "new install")} in the last 30 days` : "all time";

    const stat = (label, count, foot, tone) =>
      el("div", { className: "card orb-card static" }, [
        el("span", { className: `orb orb-${tone}`, "aria-hidden": "true" }, [dom.svgIcon(ICONS.users)]),
        el("p", { className: "kpi-label" }, [label]),
        (() => {
          const value = el("p", { className: "stat-value numeric" }, [String(count)]);
          countUp(value, `users-${label}`, count);
          return value;
        })(),
        el("p", { className: "stat-foot" }, [foot]),
      ]);
    $("user-stats").replaceChildren(
      stat("Active today", stats.activeToday, "used the extension today (UTC)", "violet"),
      stat("Last 7 days", stats.active7, "different people this week", "pink"),
      stat("Last 30 days", stats.active30, "different people this month", "sky")
    );

    const lastIndex = stats.byDay.length - 1;
    charts.renderColumnChart(
      $("users-chart"),
      stats.byDay.map(({ day, users }, index) => {
        const date = new Date(`${day}T00:00:00Z`);
        return {
          label: shortDayFormatter.format(date),
          axisLabel: (lastIndex - index) % 7 === 0 ? shortDayFormatter.format(date) : "",
          title: fullUtcDayFormatter.format(date),
          value: users,
        };
      }),
      { tooltip, unit: ["user", "users"] }
    );

    const mostUsers = Math.max(1, ...stats.versions.map((entry) => entry.users));
    $("versions-list").replaceChildren(
      ...(stats.versions.length > 0
        ? stats.versions.map(({ version, users }) =>
            el("div", { className: "version-row" }, [
              el("span", { className: "version-name" }, [`Version ${version}`]),
              el("span", { className: "version-bar", "aria-hidden": "true" }, [
                el("span", { style: { width: `${(users / mostUsers) * 100}%` } }),
              ]),
              el("span", { className: "version-count" }, [plural(users, "user")]),
            ])
          )
        : [el("p", { className: "muted" }, ["No one has used it in the last 30 days."])])
    );
  }

  // ---------- Actions ----------

  async function reloadRecords() {
    state.records = await store.getRecords();
    render();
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

    async function showUsageSettings() {
      const server = usageConfig.USAGE_SERVER;
      $("usage-server-note").textContent = server
        ? `Counting users with ${server}. Paste the admin token you set on the server (STATS_TOKEN).`
        : "Not set up. Follow “Counting users” in the README, then reload the extension.";
      $("usage-token-area").hidden = !server;
      $("usage-token").value = await readUsageToken();
      $("usage-token-remove").disabled = !$("usage-token").value;
      showMessage("usage-message", "");
    }

    $("usage-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const token = $("usage-token").value.trim();
      $("usage-save").disabled = true;
      showMessage("usage-message", "");
      try {
        if (!token) throw new Error("Paste the admin token first.");
        const stats = await usageReporter.fetchStats(usageConfig.USAGE_SERVER, token);
        await chrome.storage.local.set({ [USAGE_TOKEN_KEY]: token });
        $("usage-token-remove").disabled = false;
        showMessage("usage-message", `Connected: ${plural(stats.installs, "install")}.`, "success");
        await loadUsers();
      } catch (error) {
        showMessage("usage-message", error.message);
      } finally {
        $("usage-save").disabled = false;
      }
    });
    $("usage-token-remove").addEventListener("click", async () => {
      await chrome.storage.local.remove(USAGE_TOKEN_KEY);
      state.usersStats = null;
      $("usage-token").value = "";
      $("usage-token-remove").disabled = true;
      showMessage("usage-message", "Token removed from this browser.", "success");
      await loadUsers();
      renderUsersTeaser();
    });

    $("settings-button").addEventListener("click", () => {
      passcodeFields.forEach((id) => ($(id).value = ""));
      showMessage("passcode-message", "");
      showLearnedSummary();
      showUsageSettings();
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

  async function showApp() {
    $("app").hidden = false;
    const content = /** @type {HTMLElement} */ (document.querySelector(".content"));
    content.classList.add("first-paint");
    setTimeout(() => content.classList.remove("first-paint"), 1200);
    setUpThemeSwitch();
    setUpFilters();
    setUpSettingsDialog();
    setUpTabs();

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
      await chrome.storage.session.remove(SESSION_UNLOCK_KEY);
      location.reload();
    });

    // Live updates: any change to the records (new event, samples, clearing) re-renders.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[analyticsStore.STORAGE_KEY]) reloadRecords();
    });
    window.addEventListener("scroll", tooltip.hide, { passive: true });

    await reloadRecords();
    // Users load in the background so the Overview teaser can show them.
    if (usageConfig.USAGE_SERVER) loadUsers();
    else renderUsersTeaser();
    movePill();
  }

  async function init() {
    try {
      applyTheme((await settingsStore.get()).theme);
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
