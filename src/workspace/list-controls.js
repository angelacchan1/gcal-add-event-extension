/* Searchable, sortable recovery lists. Filtering never changes the stored records. */
(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const containers = ["draft-list", "batch-list", "receipt-list"].map((id) => document.getElementById(id));
  const search = el("input", {
    type: "search",
    id: "saved-work-search",
    placeholder: "Search event names, dates, or status",
  });
  const sort = el("select", { id: "saved-work-sort" }, [
    new Option("Newest first", "newest"),
    new Option("Oldest first", "oldest"),
    new Option("Name A–Z", "name"),
  ]);
  const status = el("select", { id: "saved-work-filter" }, [
    new Option("All saved work", "all"),
    new Option("Needs attention", "attention"),
    new Option("Confirmed saves", "saved"),
  ]);
  const reset = el("button", { type: "button", className: "button ghost", hidden: true }, ["Clear search and filter"]);
  const listView = el("button", { type: "button", "aria-pressed": "true" }, ["List"]);
  const cardsView = el("button", { type: "button", "aria-pressed": "false" }, ["Cards"]);
  const summary = el("p", {
    className: "list-result-summary",
    role: "status",
    "aria-live": "polite",
    "aria-atomic": "true",
  });
  const toolbar = el("section", { className: "saved-work-tools", "aria-label": "Find saved work" }, [
    el("label", { htmlFor: search.id }, ["Find your saved work", search]),
    el("label", { htmlFor: sort.id }, ["Sort by", sort]),
    el("label", { htmlFor: status.id }, ["Show", status]),
    el(
      "div",
      {
        className: "list-layout-options segmented glass-tabs compact",
        role: "group",
        "aria-label": "Drafts & History layout",
      },
      [listView, cardsView]
    ),
    reset,
    summary,
  ]);
  document.querySelector(".section-nav").after(toolbar);
  // Search in the top bar opens this page filtered to one event (?q=…).
  const requested = new URLSearchParams(location.search).get("q");
  if (requested) search.value = requested.slice(0, 120);
  const limit = new Map(containers.map((list) => [list, 6]));
  const storedNodes = new Map();
  const extras = new Map();
  let layout = "list";
  const observer = new MutationObserver(() => refresh());
  for (const list of containers) {
    const more = el(
      "button",
      { type: "button", className: "button ghost list-show-more", hidden: true, "aria-controls": list.id },
      ["Show more"]
    );
    const count = el("p", { className: "list-section-count" });
    const empty = globalThis.SnapCal.dom.emptyState({
      title: "No matches in this section.",
      text: "Try another name or date, or clear the filters above.",
    });
    empty.classList.add("list-no-results");
    empty.hidden = true;
    list.before(count);
    list.after(empty, more);
    extras.set(list, { more, count, empty });
    more.addEventListener("click", () => {
      const previousCount = list.querySelectorAll(".entry:not([hidden])").length;
      limit.set(list, limit.get(list) + 6);
      apply();
      const next = /** @type {HTMLElement} */ (list.querySelectorAll(".entry:not([hidden])")[previousCount]);
      if (next) {
        next.tabIndex = -1;
        next.focus({ preventScroll: true });
      }
    });
  }
  function watch() {
    for (const list of containers) observer.observe(list, { childList: true });
  }
  function refresh() {
    for (const list of containers) {
      storedNodes.set(
        list,
        [...list.children].filter((node) => node.classList.contains("entry"))
      );
      limit.set(list, 6);
    }
    apply();
  }
  function apply() {
    observer.disconnect();
    const query = search.value.trim().toLowerCase();
    let total = 0;
    let matches = 0;
    reset.hidden = !query && status.value === "all";
    for (const list of containers) {
      const nodes = storedNodes.get(list) || [];
      const { more, count, empty } = extras.get(list);
      total += nodes.length;
      const ordered = nodes.slice().sort((a, b) => {
        if (sort.value === "name")
          return a.querySelector("h3").textContent.localeCompare(b.querySelector("h3").textContent);
        const at = Date.parse(a.querySelector("time")?.dateTime || "") || 0;
        const bt = Date.parse(b.querySelector("time")?.dateTime || "") || 0;
        return sort.value === "oldest" ? at - bt : bt - at;
      });
      const filtered = ordered.filter((node) => {
        const badge = node.querySelector(".badge")?.textContent.trim().toLowerCase() || "draft";
        const isSaved = badge === "saved";
        const searchable = [node.querySelector("h3")?.textContent, node.querySelector("time")?.dateTime, badge]
          .join(" ")
          .toLowerCase();
        return (
          (!query || searchable.includes(query)) &&
          (status.value === "all" || (status.value === "saved" ? isSaved : !isSaved && !badge.includes("removed")))
        );
      });
      matches += filtered.length;
      const shown = new Set(filtered.slice(0, limit.get(list)));
      for (const node of ordered) {
        node.setAttribute("role", "listitem");
        node.hidden = !shown.has(node);
        list.append(node);
      }
      if (nodes.length) list.setAttribute("role", "list");
      else list.removeAttribute("role");
      list.dataset.layout = layout;
      count.textContent = nodes.length
        ? `${shown.size} of ${filtered.length} ${filtered.length === 1 ? "item" : "items"} shown`
        : "";
      more.hidden = filtered.length <= shown.size;
      more.textContent = `Show ${Math.min(6, filtered.length - shown.size)} more`;
      empty.hidden = !nodes.length || Boolean(filtered.length);
      // Retain the original friendly empty state for a genuinely empty collection.
      list.hidden = Boolean(nodes.length) && !filtered.length;
    }
    summary.textContent = `${matches} of ${total} saved ${total === 1 ? "item" : "items"}${query || status.value !== "all" ? " match this view" : " on this device"}.`;
    watch();
  }
  function resetPages() {
    for (const list of containers) limit.set(list, 6);
    apply();
  }
  search.addEventListener("input", resetPages);
  sort.addEventListener("change", resetPages);
  status.addEventListener("change", resetPages);
  reset.addEventListener("click", () => {
    search.value = "";
    status.value = "all";
    resetPages();
    search.focus();
  });
  for (const [button, value] of [
    [listView, "list"],
    [cardsView, "cards"],
  ])
    button.addEventListener("click", () => {
      layout = value;
      listView.setAttribute("aria-pressed", String(layout === "list"));
      cardsView.setAttribute("aria-pressed", String(layout === "cards"));
      apply();
    });
  refresh();
})();
