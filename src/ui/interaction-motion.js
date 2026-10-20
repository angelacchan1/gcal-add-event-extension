/* Selection movement follows the real accessible tab state; no duplicate navigation state. */
(function () {
  "use strict";
  function install() {
    document.querySelectorAll('[role="tablist"]').forEach((node) => {
      const tabs = /** @type {HTMLElement} */ (node);
      if (tabs.querySelector(".sliding-tab-indicator")) return;
      tabs.classList.add("sliding-tabs");
      const indicator = document.createElement("span");
      indicator.className = "sliding-tab-indicator";
      indicator.setAttribute("aria-hidden", "true");
      tabs.append(indicator);
      let positioned = false;
      function position() {
        const selected = /** @type {HTMLElement} */ (tabs.querySelector('[role="tab"][aria-selected="true"]'));
        if (!selected || !selected.getClientRects().length) {
          indicator.hidden = true;
          positioned = false;
          return;
        }
        indicator.hidden = false;
        const outer = tabs.getBoundingClientRect();
        const rect = selected.getBoundingClientRect();
        if (!positioned) indicator.style.transition = "none";
        indicator.style.width = `${rect.width}px`;
        indicator.style.height = `${rect.height}px`;
        indicator.style.transform = `translate(${rect.left - outer.left - tabs.clientLeft + tabs.scrollLeft}px, ${rect.top - outer.top - tabs.clientTop + tabs.scrollTop}px)`;
        if (!positioned) {
          void indicator.offsetWidth;
          indicator.style.transition = "";
          positioned = true;
        }
      }
      const selection = new MutationObserver(position);
      tabs
        .querySelectorAll('[role="tab"]')
        .forEach((tab) => selection.observe(tab, { attributes: true, attributeFilter: ["aria-selected", "hidden"] }));
      const resize = new ResizeObserver(position);
      resize.observe(tabs);
      tabs.querySelectorAll('[role="tab"]').forEach((tab) => resize.observe(tab));
      document.fonts.ready.then(position);
      tabs.addEventListener("scroll", position, { passive: true });
      position();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true });
  else install();
})();
