/**
 * Admin analytics dashboard (the extension's options page).
 *
 * Flow: passcode gate → load records from chrome.storage.local → render.
 * Re-renders live whenever a new event is logged.
 *
 * Users: installs and active users come from the usage server (anonymous
 * counts; see src/lib/usage-reporter.js), read with the admin token saved in
 * Settings. Everything else comes from this browser's own records.
 *
 * Interactive: choosing a day in the calendar filters Activity to that day's
 * events; choosing a category (in the chips or the category breakdown)
 * filters everything; the side rail follows the section in view.
 * Also: theme switch, settings (change passcode, erase data), and a reset for
 * a forgotten passcode (which erases the data it protected).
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
  const RANGE_OPTIONS = [7, 14, 30];
  const THEME_OPTIONS = [
    { value: "system", label: ["Auto"] },
    { value: "light", label: ["Light"] },
    { value: "dark", label: ["Dark"] },
  ];
  const TABLE_PAGE_SIZE = 12;
  const FAILED_ATTEMPT_DELAY_MS = 600;
  const COUNT_UP_MS = 600;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Colors follow the fixed category palette order, so the split reads the same as other charts.
  const INPUT_TYPE_COLORS = {
    text: "var(--cat-before-lunch)",
    screenshot: "var(--cat-fitness)",
    image: "var(--cat-academic)",
  };

  const state = {
    range: 14,
    category: "all",
    /** @type {string|null} an event date chosen in the calendar */
    day: null,
    records: [],
    visibleRows: TABLE_PAGE_SIZE,
    theme: "system",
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

  const categoryColor = (id) => `var(--cat-${categories.isValidCategory(id) ? id : "other"})`;
  const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;

  // ---------- Theme ----------

  /** @param {"system"|"light"|"dark"} theme */
  function applyTheme(theme) {
    state.theme = theme;
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }

  // ---------- Dialogs ----------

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
  }

  /** @param {string} id a category id, or "all" */
  function setCategory(id) {
    state.category = id;
    state.visibleRows = TABLE_PAGE_SIZE;
    syncCategoryChips();
    render();
  }

  // ---------- Rendering ----------

  /** The big "events added" number and three stat rows. */
  function renderOverview(rangeSummary, weekSummary) {
    const { thisWeek, lastWeek } = weekSummary;
    const change = lastWeek === 0 ? null : Math.round(((thisWeek - lastWeek) / lastWeek) * 100);
    const busiest = rangeSummary.busiestWeekday;

    const total = $("total-number");
    total.textContent = String(rangeSummary.total);
    countUp(total, "total", rangeSummary.total, "");
    $("total-foot").textContent = `in the last ${state.range} days`;

    /**
     * @param {{ label: string, value?: string, count?: number, foot: Array<Node|string> }} options
     */
    const stat = ({ label, value, count, foot }) => {
      const valueNode = el("p", { className: count === undefined ? "stat-value" : "stat-value numeric" }, [
        value ?? String(count),
      ]);
      if (count !== undefined) countUp(valueNode, label, count, "");
      return el("div", { className: "stat" }, [
        el("p", { className: "kpi-label" }, [label]),
        valueNode,
        el("p", { className: "stat-foot" }, foot),
      ]);
    };

    $("kpis").replaceChildren(
      stat({
        label: "This week",
        count: thisWeek,
        foot:
          change === null
            ? ["no data for the week before"]
            : [
                el("span", { className: `delta ${change >= 0 ? "up" : "down"}` }, [
                  `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}%`,
                ]),
                " vs. last week",
              ],
      }),
      stat({
        label: "Top category",
        value: rangeSummary.topCategory?.label ?? "—",
        foot: rangeSummary.topCategory ? [plural(rangeSummary.topCategory.count, "event")] : ["no events yet"],
      }),
      stat({
        label: "Busiest day",
        value: busiest?.label ?? "—",
        foot: busiest ? [`${plural(busiest.count, "event")} fall on ${busiest.label}s`] : ["no events yet"],
      })
    );
  }

  const shownKpiValues = new Map();

  /**
   * Animates a number from its last shown value to `target`.
   * @param {HTMLElement} node
   * @param {string} key which tile this is
   * @param {number} target
   * @param {string} suffix
   */
  function countUp(node, key, target, suffix) {
    const from = shownKpiValues.get(key) ?? 0;
    shownKpiValues.set(key, target);
    if (reducedMotion.matches || from === target) return;
    const started = performance.now();
    const step = (time) => {
      const progress = Math.min(1, (time - started) / COUNT_UP_MS);
      const eased = 1 - (1 - progress) ** 3;
      node.textContent = `${Math.round(from + (target - from) * eased)}${suffix}`;
      if (progress < 1) requestAnimationFrame(step);
    };
    node.textContent = `${from}${suffix}`;
    requestAnimationFrame(step);
  }

  function renderTrend(rangeSummary) {
    const labelEvery = state.range <= 7 ? 1 : state.range <= 14 ? 2 : 5;
    const lastIndex = rangeSummary.byDay.length - 1;
    charts.renderColumnChart(
      $("trend-chart"),
      rangeSummary.byDay.map(({ day, count }, index) => {
        const date = parseLocalDay(day);
        const showLabel = (lastIndex - index) % labelEvery === 0;
        return {
          label: dayFormatter.format(date),
          axisLabel: showLabel ? dayFormatter.format(date) : "",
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

  /** @param {EventRecord[]} records filtered by range and category */
  function renderCalendar(records) {
    const calendar = analytics.eventCalendar(records, { now: new Date(), days: state.range });
    charts.renderCalendar($("calendar-chart"), calendar, {
      tooltip,
      selectedDay: state.day,
      onSelect: (day) => {
        state.day = state.day === day ? null : day;
        state.visibleRows = TABLE_PAGE_SIZE;
        render();
      },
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

    const chosen = state.day && calendar.weeks.flat().find((cell) => cell.day === state.day);
    $("calendar-selection").replaceChildren(
      ...(chosen
        ? [
            `${longDayFormatter.format(parseLocalDay(chosen.day))}: ${plural(chosen.count, "event")}. `,
            el("a", { href: "#activity" }, ["See them in Activity"]),
          ]
        : [])
    );
  }

  function renderBreakdowns(rangeSummary, categorySummary) {
    charts.renderProportion(
      $("category-chart"),
      categorySummary.byCategory.map((category) => ({
        id: category.id,
        label: category.label,
        value: category.count,
        color: categoryColor(category.id),
      })),
      { selected: state.category, onSelect: (id) => setCategory(state.category === id ? "all" : id) }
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

  /** @param {string} isoDay → "today", "yesterday", "3 days ago" */
  function daysAgo(isoDay) {
    const today = new Date();
    const days = Math.round(
      (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - parseLocalDay(isoDay).getTime()) /
        86_400_000
    );
    return relativeFormatter.format(-days, "day");
  }

  /** @param {EventRecord[]} filtered records in range and category */
  function renderRecentTable(filtered) {
    const records = state.day ? filtered.filter((record) => record.eventDate === state.day) : filtered;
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

    // Newest first; records added the same day keep the order they were saved in.
    const rows = records
      .map((record, position) => ({ record, position }))
      .sort((a, b) => b.record.addedOn.localeCompare(a.record.addedOn) || b.position - a.position)
      .slice(0, state.visibleRows)
      .map(({ record }) =>
        el("tr", {}, [
          el("td", { className: "title" }, [
            daysAgo(record.addedOn),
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

  function render() {
    tooltip.hide(); // the element it points at is about to be replaced
    const now = new Date();
    const hasData = state.records.length > 0;
    // Sections built from this browser's records; Users comes from the usage server and always shows.
    document.querySelectorAll("[data-local]").forEach((node) => {
      /** @type {HTMLElement} */ (node).hidden = !hasData;
    });
    $("empty").hidden = hasData;
    $("sample-button").hidden = state.records.some((record) => record.sample);
    $("clear-samples-button").hidden = !state.records.some((record) => record.sample);
    if (!hasData) return;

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

    renderOverview(rangeSummary, weekSummary);
    renderTrend(rangeSummary);
    renderCalendar(filtered);
    renderBreakdowns(rangeSummary, categorySummary);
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
      renderUsers(await usageReporter.fetchStats(server, token));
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
    const installs = $("installs-number");
    installs.textContent = String(stats.installs);
    countUp(installs, "installs", stats.installs, "");
    $("installs-foot").textContent =
      stats.newInstalls > 0 ? `${plural(stats.newInstalls, "new install")} in the last 30 days` : "all time";

    const stat = (label, count, foot) => {
      const value = el("p", { className: "stat-value numeric" }, [String(count)]);
      countUp(value, label, count, "");
      return el("div", { className: "stat" }, [
        el("p", { className: "kpi-label" }, [label]),
        value,
        el("p", { className: "stat-foot" }, [foot]),
      ]);
    };
    $("user-stats").replaceChildren(
      stat("Active today", stats.activeToday, "used the extension today (UTC)"),
      stat("Last 7 days", stats.active7, "different people who used it this week"),
      stat("Last 30 days", stats.active30, "different people who used it this month")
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

    $("versions-list").replaceChildren(
      ...(stats.versions.length > 0
        ? stats.versions.map(({ version, users }) =>
            el("div", { className: "version-row" }, [
              el("span", { className: "version-name" }, [`Version ${version}`]),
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
  }

  async function loadSamples() {
    await store.addRecords(analytics.buildSampleRecords());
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
      $("usage-token").value = "";
      $("usage-token-remove").disabled = true;
      showMessage("usage-message", "Token removed from this browser.", "success");
      await loadUsers();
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
    });
  }

  /** Highlights the rail link for the section in view. */
  function setUpRailTracking() {
    const links = Array.from(document.querySelectorAll(".rail-nav a"));
    if (!("IntersectionObserver" in window) || links.length === 0) return;
    const visible = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(entry.target.id, entry.intersectionRatio);
        const current = [...visible.entries()].sort((a, b) => b[1] - a[1])[0];
        links.forEach((link) => {
          if (current && link instanceof HTMLElement && link.dataset.section === current[0]) {
            link.setAttribute("aria-current", "true");
          } else link.removeAttribute("aria-current");
        });
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    document.querySelectorAll(".content > .section").forEach((section) => observer.observe(section));
  }

  async function showApp() {
    $("app").hidden = false;
    const content = /** @type {HTMLElement} */ (document.querySelector(".content"));
    content.classList.add("first-paint");
    setTimeout(() => content.classList.remove("first-paint"), 1000);
    setUpThemeSwitch();
    setUpFilters();
    setUpSettingsDialog();
    setUpRailTracking();

    $("day-filter-clear").addEventListener("click", () => {
      state.day = null;
      render();
    });
    $("users-refresh").addEventListener("click", loadUsers);

    $("show-more-button").addEventListener("click", () => {
      state.visibleRows += TABLE_PAGE_SIZE;
      render();
    });

    $("sample-button").addEventListener("click", loadSamples);
    $("empty-sample-button").addEventListener("click", loadSamples);
    $("clear-samples-button").addEventListener("click", () => store.removeWhere((record) => record.sample === true));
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

    await Promise.all([reloadRecords(), loadUsers()]);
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
