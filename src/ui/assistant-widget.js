/* Shared, lazy-loaded assistant. Drafts stay in the frame while it is collapsed. */
(function () {
  "use strict";
  if (document.getElementById("ai-corner") || new URLSearchParams(location.search).get("assistant") === "widget")
    return;
  const root = new URL("../../", /** @type {HTMLScriptElement} */ (document.currentScript).src);
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("src/ui/assistant-widget.css", root).href;
  document.head.append(css);
  function mount() {
    const corner = document.createElement("aside");
    corner.id = "ai-corner";
    corner.setAttribute("aria-label", "AI assistant");
    const launcher = document.createElement("button");
    launcher.className = "ai-corner-launcher";
    launcher.type = "button";
    launcher.setAttribute("aria-label", "Open AI assistant");
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "ai-corner-panel");
    launcher.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
    const panel = document.createElement("section");
    panel.id = "ai-corner-panel";
    panel.hidden = true;
    panel.setAttribute("aria-labelledby", "ai-corner-title");
    const header = document.createElement("header");
    const title = document.createElement("strong");
    title.id = "ai-corner-title";
    title.textContent = "AI assistant";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close AI assistant");
    header.append(title, close);
    let frame;
    function setOpen(open) {
      if (open && !frame) {
        frame = document.createElement("iframe");
        frame.title = "AI assistant planning and event review";
        const frameUrl = new URL("src/import/import.html?assistant=widget#ai", root);
        const reviewId = new URLSearchParams(location.search).get("aiReview");
        if (reviewId && /^[a-f0-9-]{36}$/.test(reviewId)) frameUrl.searchParams.set("aiReview", reviewId);
        frame.src = frameUrl.href;
        panel.append(frame);
      }
      panel.hidden = !open;
      launcher.setAttribute("aria-expanded", String(open));
      launcher.setAttribute("aria-label", open ? "Close AI assistant" : "Open AI assistant");
      if (open) close.focus({ preventScroll: true });
      else launcher.focus({ preventScroll: true });
    }
    launcher.addEventListener("click", () => setOpen(panel.hidden));
    close.addEventListener("click", () => setOpen(false));
    // Escape closes what you're using: the panel when focus is in it or nowhere in particular (heard before an
    // event card on the page, which would otherwise close instead), the card when focus is in the card.
    window.addEventListener(
      "keydown",
      (event) => {
        const focus = document.activeElement;
        const yours = corner.contains(focus) || !focus || focus === document.body;
        if (event.key !== "Escape" || panel.hidden || !yours) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      },
      true
    );
    window.addEventListener("message", (event) => {
      if (
        event.source === frame?.contentWindow &&
        event.origin === location.origin &&
        event.data?.type === "close-ai-assistant"
      )
        setOpen(false);
    });
    document.addEventListener("open-ai-assistant", () => setOpen(true));
    panel.append(header);
    corner.append(panel, launcher);
    document.body.append(corner);
    if (location.hash === "#ai") setOpen(true);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
})();
