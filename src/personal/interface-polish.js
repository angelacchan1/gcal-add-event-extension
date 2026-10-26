(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const modes = document.querySelector(".capture-modes");
  const indicator = el("span", { className: "capture-indicator", "aria-hidden": "true" });
  modes.prepend(indicator);
  function positionIndicator() {
    const active = /** @type {HTMLElement} */ (modes.querySelector('[aria-pressed="true"]'));
    if (!active || !active.getClientRects().length) return;
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.height = `${active.offsetHeight}px`;
    indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
  }
  new MutationObserver(positionIndicator).observe(modes, {
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-pressed"],
  });
  new ResizeObserver(positionIndicator).observe(modes);
  document.fonts.ready.then(positionIndicator);
  positionIndicator();
  document.querySelectorAll(".capture-paths details").forEach((details) => {
    details.addEventListener("toggle", () => {
      if (!(/** @type {HTMLDetailsElement} */ (details).open)) return;
      document.querySelectorAll(".capture-paths details").forEach((other) => {
        if (other !== details) /** @type {HTMLDetailsElement} */ (other).open = false;
      });
    });
  });
  const header = document.querySelector(".topbar");
  let frame = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        header.classList.toggle("is-scrolled", scrollY > 40);
        frame = 0;
      });
    },
    { passive: true }
  );

  const plannerModes = el("div", { className: "planner-layout-toggle", role: "group", "aria-label": "Planner layout" });
  const calendar = el("button", { type: "button", className: "button ghost", "aria-pressed": "true" }, ["Calendar"]);
  const list = el("button", { type: "button", className: "button ghost", "aria-pressed": "false" }, ["List"]);
  plannerModes.append(calendar, list);
  document.querySelector("#planner-view .section-head").append(plannerModes);
  function layout(showCalendar) {
    document.getElementById("week-grid").hidden = !showCalendar;
    calendar.setAttribute("aria-pressed", String(showCalendar));
    list.setAttribute("aria-pressed", String(!showCalendar));
  }
  calendar.addEventListener("click", () => layout(true));
  list.addEventListener("click", () => layout(false));

  const history = document.querySelector(".account-history");
  const from = /** @type {HTMLInputElement} */ (history.querySelector('input[aria-label="History from date"]'));
  const until = /** @type {HTMLInputElement} */ (history.querySelector('input[aria-label="History through date"]'));
  const search = /** @type {HTMLInputElement} */ (history.querySelector('input[type="search"]'));
  const views = el("select", { "aria-label": "History view" }, [
    el("option", { value: "all" }, ["All history"]),
    el("option", { value: "upcoming" }, ["Upcoming"]),
    el("option", { value: "month" }, ["This month"]),
  ]);
  const save = el("button", { type: "button", className: "button ghost" }, ["Save view"]);
  const savedStatus = el("p", { role: "status", className: "muted feedback-status" });
  const chips = el("div", { className: "history-filter-chips", "aria-label": "Active history filters", hidden: true });
  history
    .querySelector("h2")
    .after(
      el("div", { className: "history-controls saved-view-controls" }, [
        el("label", { className: "toolbar-field" }, [el("span", {}, ["Show"]), views]),
        save,
      ]),
      chips,
      savedStatus
    );
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const changed = () => {
    search.dispatchEvent(new Event("input", { bubbles: true }));
    updateChips();
  };
  let saved = null;
  function updateChips() {
    chips.replaceChildren();
    [
      [search, "Search"],
      [from, "From"],
      [until, "Through"],
    ].forEach(([control, label]) => {
      const input = /** @type {HTMLInputElement} */ (control);
      if (!input.value) return;
      const chip = el(
        "button",
        { type: "button", className: "filter-chip", "aria-label": `Remove ${label.toString().toLowerCase()} filter` },
        [`${label}: ${input.value} ×`]
      );
      chip.addEventListener("click", () => {
        input.value = "";
        views.value = "all";
        changed();
      });
      chips.append(chip);
    });
    chips.hidden = !chips.childElementCount;
  }
  views.addEventListener("change", () => {
    const date = today();
    search.value = "";
    from.value = "";
    until.value = "";
    if (views.value === "upcoming") from.value = date;
    if (views.value === "month") {
      from.value = `${date.slice(0, 7)}-01`;
      const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0);
      until.value = `${date.slice(0, 7)}-${d.getDate()}`;
    }
    if (views.value === "saved" && saved) {
      search.value = saved.search;
      from.value = saved.from;
      until.value = saved.until;
    }
    changed();
  });
  [search, from, until].forEach((input) => input.addEventListener("input", updateChips));
  history.querySelectorAll("button").forEach((button) => {
    if (button.textContent === "Clear filters")
      button.addEventListener("click", () => {
        views.value = "all";
        updateChips();
      });
  });
  let revision = 0;
  save.addEventListener("click", async () => {
    const current = revision;
    const snapshot = { search: search.value, from: from.value, until: until.value };
    if (from.value && until.value && from.value > until.value) {
      savedStatus.textContent = "Correct the date range before saving.";
      return;
    }
    save.disabled = true;
    try {
      const session = await globalThis.SnapCal.googleAuth.session();
      if (current !== revision) return;
      if (!session?.user) throw new Error("Sign in to save a view.");
      await chrome.storage.local.set({ [`savedHistoryView:${session.user.id}`]: snapshot });
      if (current !== revision) return;
      saved = snapshot;
      if (!views.querySelector('[value="saved"]')) views.append(el("option", { value: "saved" }, ["My saved view"]));
      views.value = "saved";
      savedStatus.textContent = "View saved on this device.";
    } catch (error) {
      if (current === revision) savedStatus.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  });
  document.addEventListener("accountrecords", async () => {
    const current = ++revision;
    saved = null;
    views.querySelector('[value="saved"]')?.remove();
    views.value = "all";
    search.value = "";
    from.value = "";
    until.value = "";
    changed();
    savedStatus.textContent = "";
    try {
      const session = await globalThis.SnapCal.googleAuth.session();
      if (!session?.user) return;
      const key = `savedHistoryView:${session.user.id}`;
      const value = /** @type {{search?: unknown, from?: unknown, until?: unknown} | null} */ (
        (await chrome.storage.local.get(key))[key]
      );
      if (
        current !== revision ||
        !value ||
        typeof value.search !== "string" ||
        typeof value.from !== "string" ||
        typeof value.until !== "string"
      )
        return;
      saved = { search: value.search, from: value.from, until: value.until };
      views.append(el("option", { value: "saved" }, ["My saved view"]));
    } catch {
      if (current === revision) savedStatus.textContent = "Couldn't load the saved view.";
    }
  });
})();
