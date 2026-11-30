(function () {
  "use strict";
  const { analytics, categories, personalDashboard: personal, dom, charts } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  let account = null;
  let loadRevision = 0;
  const profileKey = () => `${personal.STORAGE_KEY}:${account.id}`;
  const tooltip = charts.createTooltip($("tooltip"));
  globalThis.SnapCal.popover.attach($("account-button"), $("account-panel"));
  const state = { profile: personal.sanitize(null), records: [], offset: 0, day: null, category: "all", range: 30 };
  let activeView = "overview";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const motionOff = () => reducedMotion.matches;
  /** A section coming into view as you scroll: a gentle fade and rise (the same easing as page changes). */
  function enter(node, delay = 0) {
    if (!node || motionOff()) return;
    node.animate(
      [
        { opacity: 0, transform: "translateY(16px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 500, delay, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" }
    );
  }
  const revealed = new WeakSet();
  // Sections already on screen when the page (or a view) arrives come in with it; only the ones you
  // scroll to rise in on their own, so nothing animates twice.
  let quietUntil = performance.now() + 1200;
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting || revealed.has(target)) return;
        revealed.add(target);
        if (performance.now() >= quietUntil) enter(target);
      });
    },
    { threshold: 0.12 }
  );
  document
    .querySelectorAll(".about-principles section, .support-questions details, .public-page-end")
    .forEach((node) => revealObserver.observe(node));
  // The dashboard tabs are underline tabs (src/ui/page-shell.css), so there is no sliding indicator to place.
  function positionIndicator() {}
  // While the page is still arriving (its own entrance, or the move from another page), views switch
  // without a second animation; after that, a view change moves like a page change (src/ui/app-nav.css).
  let arrived = false;
  const markArrived = () => setTimeout(() => (arrived = true), 500);
  if (document.readyState === "complete") markArrived();
  else window.addEventListener("load", markArrived, { once: true });
  /** Moves from one view to the next (the View Transitions API), unless motion is off or the page is still arriving. */
  let viewTransition = null;
  function withTransition(update) {
    viewTransition?.skipTransition();
    if (!arrived || motionOff() || !document.startViewTransition) return update();
    viewTransition = document.startViewTransition(update);
    // Skipping a transition (a quick second switch) rejects its promises; that's expected, not an error.
    viewTransition.ready.catch(() => {});
    viewTransition.finished.catch(() => {});
  }
  // The views that make up "My dashboard" in the global bar (src/ui/app-nav.js); the rest are Home.
  const WORKSPACE_VIEWS = ["planner", "activity"];
  /**
   * The page title, two lines like every page's: the second line in Google blue.
   * @param {string} first
   * @param {string} second
   */
  function setGreeting(first, second) {
    const title = $("greeting");
    if (!second) return title.replaceChildren(first.replace(/,$/, "."));
    title.replaceChildren(`${first} `, el("span", { className: "accent" }, [second]));
  }
  let signInChecked = false; // true once the saved Google sign-in has been checked
  function selectView(view, addHistory = true) {
    if (!["overview", "about", "support", "planner", "activity"].includes(view)) view = "overview";
    // My dashboard (Planner, Activity) is its own section. Signed out, it's a page about signing in,
    // never the home page with a note on top.
    const workspace = WORKSPACE_VIEWS.includes(view);
    // Signed in last time: for the moment it takes to read the saved sign-in, show neither the sign-in page nor
    // an empty dashboard (the dashboard follows right away), so the sign-in page never flashes first.
    const waiting = workspace && !account && !signInChecked && Boolean(globalThis.SnapCal.appNav?.rememberedSignIn());
    const needsSignIn = workspace && !account && !waiting;
    const changed = activeView !== view;
    activeView = view;
    quietUntil = performance.now() + 700;
    if (view !== "overview") stopPlayback();
    else globalThis.SnapCal.homeDemo?.resume();
    // Home has no header of its own under the top bar (like apple.com); My dashboard has a title and its tabs.
    document.body.dataset.section = workspace ? "dashboard" : "home";
    document.querySelector("main").dataset.view = needsSignIn ? "signin" : view;
    $("dashboard-signin").hidden = !needsSignIn;
    // While the saved sign-in is still being checked, say so rather than offering to sign in.
    $("dashboard-signin-button").disabled = $("dashboard-signup-button").disabled = needsSignIn && !signInChecked;
    $("dashboard-signin-status").textContent = needsSignIn && !signInChecked ? "Checking your sign-in…" : "";
    $("overview-view").hidden = view !== "overview";
    $("about-view").hidden = view !== "about";
    $("support-view").hidden = view !== "support";
    $("workspace-view").hidden = !account || !workspace;
    $("planner-view").hidden = view !== "planner";
    $("activity-view").hidden = view !== "activity";
    document.querySelectorAll("[data-view][role='tab']").forEach((tab) => {
      const selected = tab.getAttribute("data-view") === view;
      tab.setAttribute("aria-selected", String(selected));
      tab.setAttribute("tabindex", selected ? "0" : "-1");
      // The header shows My dashboard's two tabs, once signed in.
      /** @type {HTMLElement} */ (tab).hidden = !WORKSPACE_VIEWS.includes(tab.getAttribute("data-view")) || !account;
    });
    if (workspace && account) render();
    const url = new URL(location.href);
    url.hash = view;
    if (addHistory && location.hash !== url.hash) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    globalThis.SnapCal.appNav?.refresh();
    requestAnimationFrame(positionIndicator);
    const titles = {
      overview: "Home",
      about: "About",
      support: "Support",
      planner: "My dashboard",
      activity: "Activity",
    };
    document.title = `${needsSignIn ? "Sign in · My dashboard" : titles[view]} · GCal Add Event`;
    if (changed) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    // No entrance of its own: the page's entrance, or the view change, already moves it in once.
  }
  const tabs = [...document.querySelectorAll("[data-view][role='tab']")];
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => withTransition(() => selectView(tab.getAttribute("data-view"))));
    tab.addEventListener("keydown", (event) => {
      const key = /** @type {KeyboardEvent} */ (event).key;
      const visibleTabs = tabs.filter((item) => !(/** @type {HTMLElement} */ (item).hidden));
      const index = visibleTabs.indexOf(tab);
      const keys = {
        ArrowRight: (index + 1) % visibleTabs.length,
        ArrowLeft: (index + visibleTabs.length - 1) % visibleTabs.length,
        Home: 0,
        End: visibleTabs.length - 1,
      };
      if (!(key in keys)) return;
      event.preventDefault();
      const next = visibleTabs[keys[key]];
      withTransition(() => selectView(next.getAttribute("data-view")));
      /** @type {HTMLElement} */ (next).focus({ preventScroll: true });
    });
  });
  document
    .querySelectorAll("[data-open-page]")
    .forEach((button) => button.addEventListener("click", () => selectView(button.getAttribute("data-open-page"))));
  // The capture demo on Home (src/personal/home-demo.js) pauses whenever Home isn't showing.
  function stopPlayback() {
    globalThis.SnapCal.homeDemo?.pause();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPlayback();
  });
  $("support-search").addEventListener("input", () => {
    const query = $("support-search").value.trim().toLowerCase();
    let count = 0;
    document.querySelectorAll(".support-questions details").forEach((node) => {
      const item = /** @type {HTMLDetailsElement} */ (node);
      item.hidden = !item.textContent.toLowerCase().includes(query);
      if (!item.hidden) count++;
      item.open = Boolean(query) && !item.hidden;
    });
    $("support-search-status").hidden = !query;
    $("support-search-status").textContent = count
      ? `${count} ${count === 1 ? "answer" : "answers"} found`
      : "No matching answers. Try another search or report an issue below.";
  });
  window.addEventListener("resize", positionIndicator);
  reducedMotion.addEventListener("change", () => {
    if (motionOff()) {
      stopPlayback();
      document.getAnimations().forEach((animation) => animation.cancel());
    }
  });
  const parse = (day) => {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const dateLabel = (day) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parse(day));
  const calendarLink = (day) => {
    const d = parse(day);
    return `https://calendar.google.com/calendar/u/0/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  };

  /** "today", "tomorrow", or "on Thu, Dec 3", for the dashboard's lead line. */
  function relativeDay(day, today) {
    const diff = Math.round((parse(day).getTime() - parse(today).getTime()) / 86400000);
    if (diff === 0) return "today";
    if (diff === 1) return "tomorrow";
    return `on ${new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(parse(day))}`;
  }

  function render() {
    tooltip.hide();
    const now = new Date();
    const today = personal.isoDay(now);
    const real = state.records.filter((r) => !r.sample);
    const chosen = real.filter((r) => state.category === "all" || r.category === state.category);
    const summary = analytics.summarize(real, { now, days: 30 });
    const hour = now.getHours();
    const partOfDay = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
    setGreeting(
      state.profile.name ? `Good ${partOfDay},` : "Here’s what’s",
      state.profile.name ? `${state.profile.name}.` : "ahead."
    );
    $("week-count").textContent = String(summary.thisWeek);
    $("week-change").textContent = `${summary.lastWeek} sent last week`;
    $("upcoming-count").textContent = String(analytics.upcoming(real, { now, days: 7 }).length);
    $("top-category").textContent = summary.topCategory?.label ?? "—";
    $("top-category-note").textContent = summary.topCategory
      ? `${Math.round((summary.topCategory.count / summary.total) * 100)}% of the last 30 days`
      : "Last 30 days";
    const favorite = [...summary.byInputType].sort((a, b) => b.count - a.count)[0];
    $("top-capture").textContent = favorite?.count ? favorite.label : "—";
    $("top-capture-note").textContent = favorite?.count
      ? `${favorite.count} of ${summary.total} events`
      : "Last 30 days";
    document.body.dataset.account = account ? "signed-in" : "public";
    $("sign-in").hidden = Boolean(account);
    $("sign-up").hidden = Boolean(account);
    $("sign-out").hidden = !account;
    $("profile-button").hidden = !account;
    // Signed in, the account's choices live behind one button (a round avatar) instead of a row of links.
    $("account-button").hidden = !account;
    if (account) {
      const name = account.name || account.email || "You";
      $("account-avatar").textContent = name.trim().charAt(0).toUpperCase();
      $("account-name").textContent = name;
      $("account-email").textContent = account.email && account.email !== name ? account.email : "";
    }
    // Admin links (account panel, footer) only for admins, like the bar at the top.
    document.querySelectorAll(".admin-link").forEach((link) => {
      /** @type {HTMLElement} */ (link).hidden = account?.role !== "admin";
    });
    $("public-notice").hidden = Boolean(account);
    $("workspace-state").textContent = account ? "Personal workspace" : "Public workspace";
    // The lead sums up the week ahead, like the design's "8 events in the next 7 days. Next up: …".
    const ahead = analytics
      .upcoming(real, { now, days: 7 })
      .slice()
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    const lead = [];
    if (account) {
      lead.push(`${ahead.length} ${ahead.length === 1 ? "event" : "events"} in the next 7 days.`);
      if (ahead[0]) {
        lead.push(" Next up: ");
        lead.push(el("strong", {}, [recordName(ahead[0])]));
        lead.push(`, ${relativeDay(ahead[0].eventDate, today)}.`);
      }
    } else lead.push("A clear space for what's next.");
    $("workspace-description").replaceChildren(...lead);
    if (!account) {
      ["week-count", "upcoming-count", "top-category", "top-capture"].forEach((id) => ($(id).textContent = "—"));
      $("week-change").textContent = "Account activity";
    }

    const days = personal.weekDays(now, state.offset);
    $("week-label").textContent = `${dateLabel(days[0])} – ${dateLabel(days[6])}`;
    $("week-label").title = String(parse(days[6]).getFullYear());
    $("category-filter").replaceChildren(
      ...[{ id: "all", label: "All categories" }, ...categories.CATEGORIES].map((category) => {
        const button = el(
          "button",
          { type: "button", className: "sh-chip", "aria-pressed": String(state.category === category.id) },
          [
            category.id !== "all" &&
              el("span", {
                className: "sh-dot",
                style: { "--dot": `var(--cat-${category.id})` },
                "aria-hidden": "true",
              }),
            category.id === "all" ? "All" : category.label,
          ]
        );
        button.addEventListener("click", () => {
          state.category = category.id;
          state.day = null;
          render();
        });
        return button;
      })
    );
    $("week-grid").replaceChildren(
      ...days.map((day) => {
        const onDay = chosen.filter((r) => r.eventDate === day);
        const count = onDay.length;
        const tomorrow = personal.isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
        const tag = today === day ? "Today" : tomorrow === day ? "Tomorrow" : "";
        const button = el(
          "button",
          {
            type: "button",
            className: `day${today === day ? " today" : ""}${count ? "" : " free"}`,
            "data-day": day,
            "aria-controls": "agenda",
            "aria-pressed": String(state.day === day),
          },
          // The button's name is its own text, with the month added for screen readers only
          // (so it always contains what's on screen, which voice control relies on).
          [
            el("span", { className: "day-head" }, [
              el("span", { className: "day-label" }, [
                new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(parse(day)),
              ]),
              el("span", { className: "visually-hidden" }, [
                ` ${new Intl.DateTimeFormat(undefined, { month: "long" }).format(parse(day))} `,
              ]),
              el("span", { className: "day-date" }, [String(parse(day).getDate())]),
            ]),
            tag && el("span", { className: "day-today" }, [tag]),
            el("span", { className: "visually-hidden" }, [", "]),
            el("span", { className: "day-count visually-hidden" }, [`${count} ${count === 1 ? "event" : "events"}`]),
            count
              ? el(
                  "span",
                  { className: "day-events", "aria-hidden": "true" },
                  onDay.map((record) =>
                    el(
                      "span",
                      {
                        className: `day-event${record.saved === "missing" ? " not-saved" : ""}`,
                        style: { "--cat": `var(--cat-${record.category})` },
                      },
                      [
                        el("b", {}, [recordName(record)]),
                        el("span", {}, [
                          record.saved === "missing"
                            ? "Not saved?"
                            : record.title
                              ? categories.categoryLabel(record.category)
                              : (analytics.INPUT_TYPE_LABELS[record.inputType] ?? "Added"),
                        ]),
                      ]
                    )
                  )
                )
              : el("span", { className: "day-free", "aria-hidden": "true" }, ["Free"]),
          ]
        );
        button.addEventListener("click", () => {
          state.day = state.day === day ? null : day;
          render();
          /** @type {HTMLElement} */ (document.querySelector(`#week-grid [data-day="${day}"]`))?.focus({
            preventScroll: true,
          });
          if (!motionOff())
            $("agenda").animate(
              [
                { opacity: 0.5, transform: "translateY(6px)" },
                { opacity: 1, transform: "translateY(0)" },
              ],
              { duration: 220, easing: "ease-out" }
            );
        });
        return button;
      })
    );
    const agenda = chosen
      .filter((r) => (state.day ? r.eventDate === state.day : days.includes(r.eventDate)))
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    $("agenda-title").textContent = state.day ? `Events on ${dateLabel(state.day)}` : "This week's events";
    $("agenda-count").textContent = agenda.length ? `${agenda.length} ${agenda.length === 1 ? "event" : "events"}` : "";
    $("show-week").hidden = !state.day;
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
    const month = new Intl.DateTimeFormat(undefined, { month: "short" });
    $("agenda").replaceChildren(
      ...(agenda.length
        ? agenda.map((record) => {
            const day = parse(record.eventDate);
            return el(
              "li",
              {
                className: `agenda-row${record.saved === "missing" ? " not-saved" : ""}`,
                style: { "--cat": `var(--cat-${record.category})` },
              },
              [
                el("span", { className: "agenda-date", "aria-label": dateLabel(record.eventDate) }, [
                  el("span", { className: "agenda-weekday", "aria-hidden": "true" }, [weekday.format(day)]),
                  el("span", { className: "agenda-day", "aria-hidden": "true" }, [String(day.getDate())]),
                  el("span", { className: "agenda-month", "aria-hidden": "true" }, [month.format(day)]),
                ]),
                el("span", { className: "agenda-main" }, [
                  el("span", { className: "agenda-category" }, [
                    el("span", { className: "sh-dot", style: { "--dot": `var(--cat-${record.category})` } }),
                    recordName(record),
                  ]),
                  el("span", { className: "agenda-source" }, [
                    [
                      record.title && categories.categoryLabel(record.category),
                      analytics.INPUT_TYPE_LABELS[record.inputType],
                      `added ${dateLabel(record.addedOn)}`,
                      SAVED_NOTE[record.saved],
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ]),
                ]),
                el(
                  "a",
                  {
                    className: "sh-link agenda-open",
                    href: calendarLink(record.eventDate),
                    target: "_blank",
                    rel: "noopener",
                    "aria-label": `Open Google Calendar on ${dateLabel(record.eventDate)}`,
                  },
                  ["Open day ", el("span", { "aria-hidden": "true" }, ["↗"])]
                ),
              ]
            );
          })
        : [
            el("li", { className: "agenda-empty" }, [
              el("p", {}, [
                real.length
                  ? state.day
                    ? "Nothing on this day in this view."
                    : "Nothing this week in this view. Try another week or category."
                  : account
                    ? "Nothing yet this week."
                    : "Sign in to see your personal events.",
              ]),
              el("a", { className: "sh-link", href: "../import/import.html" }, [
                "Add event ",
                el("span", { "aria-hidden": "true" }, ["→"]),
              ]),
            ]),
          ])
    );

    const activity = analytics.summarize(chosen, { now, days: state.range });
    const index = activity.byDay.length - 1;
    charts.renderColumnChart(
      $("activity-chart"),
      activity.byDay.map(({ day, count }, i) => ({
        label: dateLabel(day),
        axisLabel: (index - i) % (state.range === 7 ? 2 : 7) === 0 ? dateLabel(day) : "",
        title: dateLabel(day),
        value: count,
      })),
      { tooltip, unit: ["event", "events"] }
    );
    $("activity-total").textContent = `${activity.total} in the last ${state.range} days`;
    $("category-bars").replaceChildren(
      ...activity.byCategory
        .filter((category) => category.count > 0)
        .sort((a, b) => b.count - a.count)
        .map((category) => {
          const share = Math.round((category.count / activity.total) * 100);
          return el("li", { style: { "--cat": `var(--cat-${category.id})` } }, [
            el("span", { className: "category-bar-label" }, [
              el("span", { className: "sh-dot", style: { "--dot": "var(--cat)" }, "aria-hidden": "true" }),
              category.label,
            ]),
            el("span", { className: "category-bar-value" }, [`${share}%`]),
            el("span", { className: "category-bar-track", "aria-hidden": "true" }, [
              el("span", { style: { width: `${share}%` } }),
            ]),
          ]);
        })
    );
    const source = [...activity.byInputType].sort((a, b) => b.count - a.count)[0];
    $("capture-insight").textContent = activity.total
      ? `${source.label} is your most-used capture method (${source.count} events).`
      : "Your capture patterns will appear after you send an event.";
    $("category-insight").textContent = activity.topCategory
      ? `${activity.topCategory.label} makes up ${Math.round((activity.topCategory.count / activity.total) * 100)}% of your activity.`
      : "No category activity in this period.";
    $("rhythm-insight").textContent = activity.busiestWeekday
      ? `${activity.busiestWeekday.label} has the most event dates in this period.`
      : "No event dates in this period.";
    document
      .querySelectorAll("[data-range]")
      .forEach((node) =>
        node.setAttribute("aria-pressed", String(Number(node.getAttribute("data-range")) === state.range))
      );
  }

  const retry = el("button", { className: "button ghost", type: "button", hidden: true }, ["Retry"]);
  const dismiss = el(
    "button",
    { className: "button ghost", type: "button", hidden: true, "aria-label": "Dismiss error" },
    ["Dismiss"]
  );
  $("status").after(retry, dismiss);
  retry.addEventListener("click", async () => {
    retry.disabled = true;
    try {
      if (account) await load();
      else await signIn();
      $("status").hidden = retry.hidden = dismiss.hidden = true;
    } catch (error) {
      showError(error);
    } finally {
      retry.disabled = false;
    }
  });
  dismiss.addEventListener("click", () => {
    $("status").hidden = retry.hidden = dismiss.hidden = true;
  });
  function showError(error) {
    if (account) {
      document.querySelector("header").hidden = false;
      document.querySelector("main").hidden = false;
    }
    $("status").textContent = error.message ?? "Couldn't load your dashboard.";
    $("status").hidden = false;
    retry.hidden = dismiss.hidden = false;
    $("status").scrollIntoView({ block: "nearest" });
  }
  // A record deleted in History (src/personal/experience.js) leaves every view.
  document.addEventListener("historydeleted", (event) => {
    state.records = state.records.filter((record) => record.id !== /** @type {CustomEvent} */ (event).detail);
    document.dispatchEvent(new CustomEvent("accountrecords", { detail: state.records }));
    render();
  });
  async function load() {
    const revision = ++loadRevision;
    const owner = account;
    $("workspace-view").setAttribute("aria-busy", "true");
    let records;
    try {
      records = await globalThis.SnapCal.googleAuth.api("/v1/me/events");
    } finally {
      if (revision === loadRevision) $("workspace-view").setAttribute("aria-busy", "false");
    }
    if (!owner || owner !== account || revision !== loadRevision) return;
    state.records = (Array.isArray(records) ? records : []).map(analytics.sanitizeRecord).filter(Boolean);
    await addHistoryDetails(state.records);
    if (revision !== loadRevision) return;
    document.dispatchEvent(new CustomEvent("accountrecords", { detail: state.records }));
    render();
    checkOpenedEvents(revision);
  }
  /**
   * Adds what this computer knows about each record (src/lib/history-details.js): its title, and `saved`:
   * "unsure" when it was only opened in a Calendar tab. Never sent back to the server.
   */
  async function addHistoryDetails(records) {
    const response = await chrome.runtime
      .sendMessage({ type: "HISTORY_DETAILS", ids: records.map((r) => r.id) })
      .catch(() => null);
    const details = (response?.ok && response.details) || {};
    for (const record of records)
      Object.assign(record, {
        title: details[record.id]?.title || "",
        saved: details[record.id]?.opened ? "unsure" : "",
      });
  }
  /** Then, with Calendar connected, whether those opened events were saved there ("saved" or "missing"). */
  async function checkOpenedEvents(revision) {
    const unsure = state.records.filter((r) => r.saved === "unsure");
    if (!unsure.length) return;
    const response = await chrome.runtime
      .sendMessage({ type: "HISTORY_CHECK", records: unsure.map(({ id, eventDate }) => ({ id, eventDate })) })
      .catch(() => null);
    const checked = (response?.ok && response.checked) || {};
    if (revision !== loadRevision || !Object.keys(checked).length) return;
    for (const record of state.records)
      if (checked[record.id]) record.saved = checked[record.id] === "saved" ? "" : "missing";
    document.dispatchEvent(new CustomEvent("historydetails"));
    render();
  }
  /** What a record is called: its title, or its category for records added before titles were kept. */
  const recordName = (record) => record.title || categories.categoryLabel(record.category);
  const SAVED_NOTE = { unsure: "Opened in Calendar, not confirmed", missing: "Not found in Google Calendar" };
  $("previous-week").addEventListener("click", () => {
    state.offset--;
    state.day = null;
    render();
  });
  $("next-week").addEventListener("click", () => {
    state.offset++;
    state.day = null;
    render();
  });
  $("this-week").addEventListener("click", () => {
    state.offset = 0;
    state.day = null;
    render();
  });
  $("show-week").addEventListener("click", () => {
    state.day = null;
    render();
  });
  document.querySelectorAll("[data-range]").forEach((node) =>
    node.addEventListener("click", () => {
      state.range = Number(node.getAttribute("data-range"));
      render();
    })
  );
  $("profile-category").replaceChildren(
    ...[{ id: "all", label: "All categories" }, ...categories.CATEGORIES].map((c) =>
      el("option", { value: c.id }, [c.label])
    )
  );
  $("profile-button").addEventListener("click", () => {
    $("profile-name").value = state.profile.name;
    $("profile-category").value = state.profile.category;
    $("profile-dialog").showModal();
  });
  $("profile-cancel").addEventListener("click", () => $("profile-dialog").close());
  const deleteDialog = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "delete-dialog" }, [
      el("h2", {}, ["Clear dashboard history?"]),
      el("p", { className: "muted" }, [
        "This removes your account's capture history. Events in Google Calendar are not deleted.",
      ]),
    ])
  );
  const deleteCancel = el("button", { type: "button", className: "button ghost" }, ["Cancel"]);
  const deleteConfirm = /** @type {HTMLButtonElement} */ (
    el("button", { type: "button", className: "button primary" }, ["Clear history"])
  );
  deleteDialog.append(el("div", { className: "history-controls" }, [deleteCancel, deleteConfirm]));
  document.body.append(deleteDialog);
  deleteCancel.addEventListener("click", () => deleteDialog.close());
  $("clear-account-history").addEventListener("click", async () => {
    deleteDialog.showModal();
    deleteCancel.focus();
  });
  deleteConfirm.addEventListener("click", async () => {
    const owner = account;
    if (!owner) return deleteDialog.close();
    deleteConfirm.disabled = true;
    try {
      await globalThis.SnapCal.googleAuth.api("/v1/me/events", { method: "DELETE" });
      if (account !== owner) return;
      await load();
      deleteDialog.close();
      $("profile-dialog").close();
    } catch (error) {
      deleteDialog.close();
      $("profile-dialog").close();
      showError(error);
    } finally {
      deleteConfirm.disabled = false;
    }
  });
  $("delete-account").addEventListener("click", () => {
    const owner = account;
    if (!owner) return;
    const dialog = el("dialog", { className: "delete-dialog", "aria-labelledby": "delete-account-title" });
    const form = el("form");
    const input = el("input", { id: "delete-account-confirm", autocomplete: "off", required: true });
    const message = el("p", { role: "alert" });
    const cancel = el("button", { type: "button", className: "button ghost" }, ["Cancel"]);
    const confirm = el("button", { type: "submit", className: "button danger", disabled: true }, [
      "Delete account permanently",
    ]);
    form.append(
      el("h2", { id: "delete-account-title" }, ["Delete your account?"]),
      el("p", {}, [
        "Permanently delete your registration, dashboard history, AI usage records, and all app sessions. Google Calendar events and other saved local work remain. You can create a new account later.",
      ]),
      el("label", { htmlFor: input.id }, ["Type DELETE to confirm"]),
      input,
      message,
      el("div", { className: "dialog-actions" }, [cancel, confirm])
    );
    dialog.append(form);
    document.body.append(dialog);
    input.addEventListener("input", () => {
      confirm.disabled = input.value !== "DELETE";
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (input.value !== "DELETE" || account !== owner || confirm.disabled) return;
      confirm.disabled = true;
      cancel.disabled = true;
      input.disabled = true;
      try {
        await globalThis.SnapCal.googleAuth.api("/v1/me/account", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: "DELETE" }),
        });
        if (account !== owner) return dialog.close();
        await chrome.storage.local.remove(profileKey());
        await globalThis.SnapCal.googleAuth.signOut();
        dialog.close();
        resetPublic();
        globalThis.SnapCal.appNav.notify("Your account has been deleted.");
      } catch (error) {
        message.textContent = error.message || "Account deletion failed. Try again.";
        confirm.disabled = false;
        cancel.disabled = false;
        input.disabled = false;
      }
    });
    dialog.showModal();
    input.focus();
  });
  $("profile-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const profile = personal.sanitize({
      name: $("profile-name").value,
      category: $("profile-category").value,
    });
    try {
      await chrome.storage.local.set({ [profileKey()]: profile });
      state.profile = profile;
      state.category = profile.category;
      state.day = null;
      $("profile-dialog").close();
      render();
    } catch (error) {
      showError(error);
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    const update = changes[globalThis.SnapCal.googleAuth.EVENTS_UPDATED_KEY]?.newValue;
    if (
      area === "local" &&
      account &&
      update &&
      typeof update === "object" &&
      "accountId" in update &&
      update.accountId === account.id
    )
      load().catch(showError);
    if (area === "session" && changes.googleDashboardSession && !changes.googleDashboardSession.newValue)
      resetPublic(activeView);
  });
  window.addEventListener("scroll", tooltip.hide, { passive: true });
  async function openAccount(user) {
    account = user;
    const key = profileKey();
    const saved = (await chrome.storage.local.get(key))[key];
    if (account !== user) return;
    state.profile = personal.sanitize(saved ?? { name: account.name });
    state.category = state.profile.category;
    render();
    // Show the destination while its records load, so slow requests have a useful loading state.
    if (signingIn) selectView("planner");
    else if (WORKSPACE_VIEWS.includes(activeView)) selectView(activeView, false);
    await load();
  }
  /**
   * Back to signed out. Signing out goes to Home; when the sign-in ends on its own (it expired, or was signed
   * out in another tab), the page stays where it is, so My dashboard shows its sign-in page instead.
   * @param {string} [view]
   */
  function resetPublic(view = "overview") {
    deleteDialog.close();
    retry.hidden = dismiss.hidden = true;
    document.dispatchEvent(new CustomEvent("accountrecords", { detail: [] }));
    account = null;
    state.records = [];
    state.profile = personal.sanitize(null);
    state.category = "all";
    state.day = null;
    $("profile-dialog").close();
    $("status").hidden = true;
    selectView(view);
    render();
  }
  let signingIn = false;
  async function signIn(signUp = false) {
    if (signingIn) return;
    signingIn = true;
    const activeButton = $(signUp ? "sign-up" : "sign-in");
    activeButton.textContent = "Connecting...";
    document.querySelector(".account-actions").setAttribute("aria-busy", "true");
    $("sign-in").disabled = true;
    $("sign-up").disabled = true;
    $("connect-account").disabled = true;
    $("status").hidden = true;
    try {
      const user = await globalThis.SnapCal.googleAuth.signIn({ intent: signUp ? "signup" : "signin" });
      await openAccount(user);
      if (account) {
        selectView("planner");
        if (user.isNewAccount === true) $("profile-button").click();
        else if (signUp)
          globalThis.SnapCal.appNav.notify("You already have an account. Welcome back — you’re signed in.");
      }
    } catch (error) {
      showError(error);
    } finally {
      signingIn = false;
      $("sign-in").textContent = "Sign in";
      $("sign-up").textContent = "Sign up";
      document.querySelector(".account-actions").setAttribute("aria-busy", "false");
      $("sign-in").disabled = false;
      $("sign-up").disabled = false;
      $("connect-account").disabled = false;
    }
  }
  // The top bar's account menu (the same on every page) also offers Home's own Personalize.
  globalThis.SnapCal.appNav?.registerAccountItems(() => [
    { label: "Personalize dashboard", run: () => $("profile-button").click() },
  ]);
  $("sign-in").addEventListener("click", () => signIn());
  $("sign-up").addEventListener("click", () => signIn(true));
  $("connect-account").addEventListener("click", () => signIn());
  document
    .querySelectorAll("[data-account-entry]")
    .forEach((button) => button.addEventListener("click", () => (account ? selectView("planner") : signIn())));
  const requestedView = location.hash.slice(1);
  render();
  selectView(requestedView, false);
  const firstView = activeView;
  window.addEventListener("hashchange", () => withTransition(() => selectView(location.hash.slice(1), false)));
  $("dashboard-signin-button").addEventListener("click", () => signIn());
  $("dashboard-signup-button").addEventListener("click", () => signIn(true));
  (async () => {
    const auth = globalThis.SnapCal.googleAuth;
    // The saved sign-in (in this browser, no network) opens the dashboard right away, so a signed-in person never
    // waits on the server, or sees the sign-in page first. The server's check follows and corrects it if needed.
    const saved = auth.configured() ? await auth.session().catch(() => null) : null;
    signInChecked = true;
    if (saved?.user) {
      openAccount(saved.user).catch(showError);
      if (activeView === firstView) selectView(requestedView || "planner", false);
    } else if (WORKSPACE_VIEWS.includes(activeView)) selectView(activeView, false);
    let user = null;
    try {
      user = await auth.verify();
    } catch (error) {
      // Checking failed (offline, server down): offer Sign in instead of "Checking your sign-in…" forever.
      signInChecked = true;
      if (WORKSPACE_VIEWS.includes(activeView) && !account) selectView(activeView, false);
      throw error;
    }
    signInChecked = true;
    if (!user && account) {
      // The saved sign-in no longer works (expired, or signed out elsewhere): signed out, on the same page.
      resetPublic(activeView);
      return;
    }
    // Unless the person has already moved on: a link that names a page (Home, About, My dashboard)
    // opens that page, and with no page named, a signed-in person lands on their dashboard.
    if (user && (user.id !== account?.id || user.role !== account?.role || user.name !== account?.name))
      await openAccount(user);
    // Same person: keep the same object, so the records load that's already running isn't thrown away.
    else if (user) Object.assign(account, user);
    // Signed up from the top bar on another page: finish with the Personalize step, like Sign up here.
    const params = new URLSearchParams(location.search);
    if (params.has("signup")) {
      params.delete("signup");
      const clean = new URL(location.href);
      clean.search = params.toString();
      history.replaceState(null, "", clean);
      if (account) {
        selectView("planner", false);
        if (saved?.user?.isNewAccount === true) $("profile-button").click();
        else globalThis.SnapCal.appNav.notify("You already have an account. Welcome back — you’re signed in.");
        return;
      }
    }
    if (activeView !== firstView) return;
    if (account) selectView(requestedView || "planner", false);
    else if (WORKSPACE_VIEWS.includes(requestedView)) selectView(requestedView, false);
  })().catch(showError);
  $("sign-out").addEventListener("click", async () => {
    resetPublic();
    try {
      await globalThis.SnapCal.googleAuth.signOut();
    } catch (error) {
      showError(error);
    }
  });
})();
