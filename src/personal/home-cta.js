/* Closing download action shares the hero's download and installation behavior. */
(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const primary = /** @type {HTMLAnchorElement|null} */ (document.querySelector("[data-local-download]"));
  if (!primary) return;
  const download = el("button", { type: "button", className: "button primary home-closing-download" }, [
    primary.textContent.trim(),
  ]);
  download.addEventListener("click", () => {
    primary.click();
    const guide = /** @type {HTMLDialogElement|null} */ (document.querySelector(".download-guide"));
    if (guide?.open)
      guide.addEventListener(
        "close",
        () => {
          if (download.isConnected) download.focus({ preventScroll: true });
        },
        { once: true }
      );
  });
  // Packaged installations may offer installation instructions instead of a hosted ZIP.
  new MutationObserver(() => {
    download.textContent = primary.textContent.trim();
  }).observe(primary, { childList: true, characterData: true, subtree: true });
  const closing = el("section", { className: "home-next-step", "aria-labelledby": "home-closing-title" }, [
    el("div", { className: "home-closing-copy" }, [
      el("h2", { id: "home-closing-title", className: "section-title" }, ["Make room for your next event."]),
      el("p", { className: "home-closing-description" }, ["Ready when you are."]),
    ]),
    download,
  ]);
  document.getElementById("overview-view").append(closing);
})();
