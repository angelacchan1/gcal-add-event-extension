/* Small enhancements stay tied to real controls and current loading state. */
(function () {
  "use strict";
  function install() {
    const nav = /** @type {HTMLElement | null} */ (document.querySelector(".app-nav"));
    function scroll() {
      nav?.classList.toggle("is-scrolled", scrollY > 16);
      // How far down the page you are, 0–100%: the four-color stripe under the bar fills to match.
      const room = document.documentElement.scrollHeight - innerHeight;
      const progress = room > 0 ? Math.max(0, Math.min(1, scrollY / room)) : 0;
      nav?.style.setProperty("--scroll-progress", `${(progress * 100).toFixed(2)}%`);
    }
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", scroll, { passive: true });
    scroll();
    document.addEventListener("change", (event) => {
      const field = event.target;
      if (!(
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement ||
        field instanceof HTMLSelectElement
      ))
        return;
      if (!event.isTrusted || field.type === "search") return;
      field.classList.remove("field-updated");
      void field.offsetWidth;
      field.classList.add("field-updated");
      setTimeout(() => field.classList.remove("field-updated"), 700);
    });
    const workspace = document.getElementById("workspace-view");
    if (workspace) {
      const loading = document.createElement("div");
      loading.className = "dashboard-loading";
      loading.setAttribute("aria-hidden", "true");
      for (let i = 0; i < 3; i++) {
        const row = document.createElement("div");
        row.className = "loading-placeholder";
        loading.append(row);
      }
      workspace.prepend(loading);
      function update() {
        loading.hidden = workspace.getAttribute("aria-busy") !== "true";
      }
      new MutationObserver(update).observe(workspace, { attributes: true, attributeFilter: ["aria-busy"] });
      update();
    }
    const image = document.getElementById("preview-image");
    if (image) {
      const frame = document.createElement("div");
      frame.className = "image-comparison";
      image.before(frame);
      frame.append(image);
      const original = document.createElement("img");
      original.alt = "Original image before preparation";
      original.className = "comparison-original";
      frame.append(original);
      const label = document.createElement("label");
      label.className = "comparison-control";
      label.textContent = "Compare original and prepared image";
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.value = "50";
      slider.setAttribute("aria-label", "Original image visible percentage");
      const value = document.createElement("output");
      value.textContent = "50% original · 50% prepared";
      label.append(slider, value);
      frame.after(label);
      label.hidden = true;
      function update() {
        frame.style.setProperty("--comparison-split", `${slider.value}%`);
        slider.setAttribute("aria-valuetext", `${slider.value}% original`);
        value.textContent = `${slider.value}% original · ${100 - Number(slider.value)}% prepared`;
      }
      slider.addEventListener("input", update);
      update();
      document.addEventListener("preparedimage", (event) => {
        const detail = /** @type {CustomEvent} */ (event).detail;
        original.src = detail.original;
        label.hidden = false;
        frame.classList.add("has-original");
        update();
      });
      new MutationObserver(() => {
        if (image.closest("[hidden]")) {
          label.hidden = true;
          frame.classList.remove("has-original");
          original.removeAttribute("src");
        }
      }).observe(document.getElementById("preview"), { attributes: true, attributeFilter: ["hidden"] });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true });
  else install();
})();
