(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const main = document.querySelector("main");
  main.id = "product-main";
  main.setAttribute("tabindex", "-1");
  document.body.prepend(el("a", { href: "#product-main", className: "skip-link" }, ["Skip to content"]));
  document.querySelector(".skip-link").addEventListener("click", (event) => {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: "start" });
  });
  const nav = document.querySelector(".product-tabs");
  // The top bar (src/ui/app-nav.js) has its own menu on narrow screens, so this page adds none.
  const closeMenu = () => {};
  // This page's sections join the search in the top bar (⌘K, src/ui/app-nav.js): every page of both
  // sections (the header shows only the current section's tabs). Signed out, the dashboard pages explain
  // how to sign in.
  globalThis.SnapCal.appNav?.registerCommands(() => [
    ...[...nav.querySelectorAll("button[data-view]")].map((tab) => ({
      label: tab.textContent.trim(),
      keywords: "section page home dashboard",
      run: () => {
        closeMenu();
        /** @type {HTMLElement} */ (tab).click();
      },
    })),
    {
      label: "Watch the capture demo",
      keywords: "how highlight screenshot image demo capture methods",
      run: () => {
        closeMenu();
        /** @type {HTMLElement} */ (document.getElementById("tab-overview")).click();
        document.getElementById("capture-title").focus();
        document.getElementById("capture-title").scrollIntoView({ block: "start" });
      },
    },
  ]);
  const search = el("input", {
    type: "search",
    placeholder: "Search title, category, date or capture method",
    "aria-label": "Search your event history",
  });
  const from = el("input", { type: "date", "aria-label": "History from date" });
  const until = el("input", { type: "date", "aria-label": "History through date" });
  const exportButton = el("button", { type: "button", className: "button ghost" }, ["Export history"]);
  const resetFilters = el("button", { type: "button", className: "button ghost", hidden: true }, ["Clear filters"]);
  const historySort = el("select", { "aria-label": "History sort order" }, [
    new Option("Latest event first", "newest"),
    new Option("Earliest event first", "oldest"),
  ]);
  const historyCount = el("p", { role: "status", "aria-live": "polite", className: "list-section-count" });
  const historyMore = el("button", { type: "button", className: "button ghost", hidden: true }, ["Show more history"]);
  const rows = el("div", { className: "history-rows" });
  let historyLimit = 20;
  const rangeStatus = el("p", { role: "alert", className: "history-filter-error", hidden: true });
  const history = el("section", { className: "account-history" }, [
    el("h2", { className: "history-title" }, ["History"]),
    el("div", { className: "history-controls filter-toolbar", role: "group", "aria-label": "Filter event history" }, [
      el("label", { className: "toolbar-field" }, [el("span", {}, ["Search history"]), search]),
      el("label", { className: "toolbar-field" }, [el("span", {}, ["From"]), from]),
      el("label", { className: "toolbar-field" }, [el("span", {}, ["Through"]), until]),
      el("label", { className: "toolbar-field" }, [el("span", {}, ["Sort by"]), historySort]),
      resetFilters,
      exportButton,
    ]),
    rangeStatus,
    historyCount,
    rows,
    historyMore,
  ]);
  document.getElementById("activity-view").append(history);
  let records = [];
  // Titles, and which events were only opened in a Calendar tab, from this computer (src/lib/history-details.js).
  let details = {};
  const titleOf = (r) => details[r.id]?.title || "";
  const methodOf = (r) =>
    `${globalThis.SnapCal.analytics.INPUT_TYPE_LABELS[r.inputType]}${details[r.id]?.opened ? " · Opened in Calendar, not confirmed" : ""}`;

  /** A Delete button that asks once more before deleting the record everywhere (the Calendar event stays). */
  function deleteButton(r) {
    const button = el("button", { type: "button", className: "button ghost history-delete" }, ["Delete"]);
    let armed = false;
    button.addEventListener("click", async () => {
      if (!armed) {
        armed = true;
        button.textContent = "Confirm delete";
        button.setAttribute("aria-label", `Confirm deleting ${titleOf(r) || "this event"} from your history`);
        return;
      }
      button.disabled = true;
      try {
        const response = await chrome.runtime.sendMessage({ type: "HISTORY_DELETE", id: r.id, eventDate: r.eventDate });
        if (!response?.ok) throw new Error(response?.error || "Couldn't delete this entry.");
        document.dispatchEvent(new CustomEvent("historydeleted", { detail: r.id }));
      } catch (error) {
        button.disabled = false;
        armed = false;
        button.textContent = "Delete";
        historyCount.textContent = error.message;
      }
    });
    return button;
  }

  function renderHistory() {
    resetFilters.hidden = !search.value && !from.value && !until.value;
    const invalidRange = Boolean(from.value && until.value && from.value > until.value);
    rangeStatus.hidden = !invalidRange;
    rangeStatus.textContent = invalidRange ? "The end date must be on or after the start date." : "";
    from.setAttribute("aria-invalid", String(invalidRange));
    until.setAttribute("aria-invalid", String(invalidRange));
    exportButton.disabled = !records.length;
    if (invalidRange) {
      rows.replaceChildren();
      historyCount.textContent = "";
      historyMore.hidden = true;
      return;
    }
    const query = search.value.trim().toLowerCase();
    const filtered = records.filter(
      (r) =>
        (!from.value || r.eventDate >= from.value) &&
        (!until.value || r.eventDate <= until.value) &&
        `${r.eventDate} ${titleOf(r)} ${globalThis.SnapCal.categories.categoryLabel(r.category)} ${methodOf(r)}`
          .toLowerCase()
          .includes(query)
    );
    rows.replaceChildren(
      ...(filtered.length
        ? filtered
            .slice()
            .sort((a, b) =>
              historySort.value === "oldest"
                ? a.eventDate.localeCompare(b.eventDate)
                : b.eventDate.localeCompare(a.eventDate)
            )
            .slice(0, historyLimit)
            .map((r) =>
              el("div", { className: "history-row", role: "listitem", tabIndex: -1 }, [
                el("time", { dateTime: r.eventDate }, [r.eventDate]),
                el("strong", { className: "history-title" }, [titleOf(r) || "Untitled event"]),
                el("span", {}, [globalThis.SnapCal.categories.categoryLabel(r.category)]),
                el("span", { className: "muted" }, [methodOf(r)]),
                deleteButton(r),
              ])
            )
        : [
            globalThis.SnapCal.dom.emptyState({
              title: "No matching events",
              text: "No events match this view. Try another date or clear the filters.",
              href: "../import/import.html",
              label: "Add event",
            }),
          ])
    );
    if (filtered.length) rows.setAttribute("role", "list");
    else rows.removeAttribute("role");
    historyCount.textContent = `${Math.min(historyLimit, filtered.length)} of ${filtered.length} events shown`;
    historyMore.hidden = historyLimit >= filtered.length;
    exportButton.disabled = !records.length;
  }
  function resetHistoryPage() {
    historyLimit = 20;
    renderHistory();
  }
  [search, from, until].forEach((control) => control.addEventListener("input", resetHistoryPage));
  historySort.addEventListener("change", resetHistoryPage);
  historyMore.addEventListener("click", () => {
    const previous = historyLimit;
    historyLimit += 20;
    renderHistory();
    /** @type {HTMLElement} */ (rows.querySelectorAll(".history-row")[previous])?.focus({ preventScroll: true });
  });
  resetFilters.addEventListener("click", () => {
    search.value = from.value = until.value = "";
    resetHistoryPage();
    search.focus();
  });
  document.addEventListener("accountrecords", async (event) => {
    records = /** @type {CustomEvent} */ (event).detail;
    resetHistoryPage();
    const shown = records;
    const response = await chrome.runtime
      .sendMessage({ type: "HISTORY_DETAILS", ids: records.map((r) => r.id) })
      .catch(() => null);
    if (records !== shown) return;
    details = (response?.ok && response.details) || {};
    renderHistory();
  });
  exportButton.addEventListener("click", () => {
    if (!records.length) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
    const link = el("a", { href: url, download: "gcal-event-history.json" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
