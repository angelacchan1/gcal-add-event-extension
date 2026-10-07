(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const dialog = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "record-peek", "aria-labelledby": "record-peek-title" })
  );
  const contents = el("div");
  const close = el("button", { type: "button", className: "button ghost" }, ["Close"]);
  close.addEventListener("click", () => dialog.close());
  dialog.append(el("h2", { id: "record-peek-title" }, ["Capture details"]), contents, close);
  document.body.append(dialog);
  function attach() {
    document.querySelectorAll(".history-row, .agenda-row, #recent-table tr").forEach((row) => {
      if (row.querySelector(".peek-button") || row.querySelector("td[colspan]")) return;
      const button = el(
        "button",
        { type: "button", className: "button ghost peek-button", title: "View capture details" },
        ["Details"]
      );
      button.addEventListener("click", () => {
        const clone = row.cloneNode(true);
        /** @type {Element} */ (clone).querySelectorAll("button, a").forEach((n) => n.remove());
        contents.replaceChildren(
          el("p", {}, [
            [.../** @type {Element} */ (clone).children]
              .map((child) => child.textContent.trim())
              .filter(Boolean)
              .join(" · "),
          ]),
          el("p", { className: "muted" }, [
            "Dates, categories, and capture methods only. Calendar changes are not synced.",
          ])
        );
        dialog.showModal();
      });
      if (row.tagName === "TR") row.lastElementChild.append(button);
      else row.append(button);
    });
  }
  const records = document.querySelector("#workspace-view") || document.querySelector("#app");
  if (records) new MutationObserver(attach).observe(records, { childList: true, subtree: true });
  document.addEventListener("accountrecords", () => dialog.close());
  attach();
})();
