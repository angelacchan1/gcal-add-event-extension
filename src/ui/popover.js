/**
 * Small dropdown panels (the account menu, "More" options): a button that shows and hides a panel,
 * with aria-expanded kept in step, Esc and a click outside to close, and focus moved into the
 * panel on open and back to the button on Esc. Keeps busy bars down to a few clear controls.
 */
(function (global) {
  "use strict";

  /** Every open panel, so opening one closes the others. */
  const open = new Set();

  /**
   * @param {HTMLElement} button
   * @param {HTMLElement} panel
   * @returns {{ close: () => void }}
   */
  function attach(button, panel) {
    panel.classList.add("popover-panel");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", panel.id);
    panel.hidden = true;
    panel.inert = true;

    function close({ returnFocus = false } = {}) {
      if (panel.hidden) return;
      panel.hidden = true;
      panel.inert = true;
      button.setAttribute("aria-expanded", "false");
      open.delete(close);
      if (returnFocus) button.focus();
    }

    function show() {
      for (const other of open) other();
      panel.hidden = false;
      panel.inert = false;
      button.setAttribute("aria-expanded", "true");
      open.add(close);
      const first = /** @type {HTMLElement|null} */ (
        panel.querySelector("a[href], button:not([disabled]):not([hidden]), input, select")
      );
      first?.focus({ preventScroll: true });
    }

    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (panel.hidden) show();
      else close();
    });
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close({ returnFocus: true });
      }
    });
    document.addEventListener("click", (event) => {
      if (!panel.hidden && !panel.contains(/** @type {Node} */ (event.target))) close();
    });
    // Choosing something in the panel (a link or a plain button) closes it.
    panel.addEventListener("click", (event) => {
      const choice = /** @type {HTMLElement} */ (event.target).closest("a, button.menu-item");
      if (choice) close();
    });
    return { close: () => close() };
  }

  (global.SnapCal ??= {}).popover = { attach };
})(globalThis);
