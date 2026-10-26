(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const dialog = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "record-peek", "aria-labelledby": "record-peek-title" })
  );
  const contents = el("div");
  const close = el("button", { type: "button", className: "button ghost dialog-close", "aria-label": "Close" }, ["×"]);
  let opener = null,
    scrollPosition = 0,
    sourceRect = null;
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (opener?.isConnected) {
      opener.focus({ preventScroll: true });
      window.scrollTo({ top: scrollPosition, behavior: "instant" });
    }
    opener = null;
  });
  dialog.append(
    el("header", { className: "dialog-heading" }, [el("h2", { id: "record-peek-title" }, ["Capture details"]), close]),
    contents
  );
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
        opener = button;
        scrollPosition = scrollY;
        sourceRect = row.getBoundingClientRect();
        const clone = row.cloneNode(true);
        /** @type {Element} */ (clone).querySelectorAll("button, a").forEach((n) => n.remove());
        contents.replaceChildren(
          el("div", { className: "peek-context" }, [
            ...[.../** @type {Element} */ (clone).children]
              .map((child) => child.textContent.trim())
              .filter(Boolean)
              .map((text) => el("p", {}, [text])),
          ]),
          el("p", { className: "muted" }, [
            "Dates, categories, and capture methods only. Calendar changes are not synced.",
          ])
        );
        dialog.showModal();
        if (
          !matchMedia("(prefers-reduced-motion: reduce)").matches &&
          !document.documentElement.classList.contains("motion-reduced")
        ) {
          const target = dialog.getBoundingClientRect();
          const dx = Math.max(
            -80,
            Math.min(80, sourceRect.left + sourceRect.width / 2 - target.left - target.width / 2)
          );
          const dy = Math.max(
            -80,
            Math.min(80, sourceRect.top + sourceRect.height / 2 - target.top - target.height / 2)
          );
          dialog.animate(
            [
              { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(.98)` },
              { opacity: 1, transform: "translate(0,0) scale(1)" },
            ],
            { duration: 220, easing: "cubic-bezier(.22,1,.36,1)" }
          );
        }
      });
      if (row.tagName === "TR") row.lastElementChild.append(button);
      else row.append(button);
    });
  }
  const records = document.querySelector("#workspace-view") || document.querySelector("#app");
  if (records) new MutationObserver(attach).observe(records, { childList: true, subtree: true });
  document.addEventListener("accountrecords", () => {
    opener = null;
    dialog.close();
  });
  attach();
})();
