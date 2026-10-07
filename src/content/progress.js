/**
 * A small "working on it" pill shown at the top of the page while something
 * slow runs (reading text in an image). Lives in a closed shadow root.
 */
(function (global) {
  "use strict";

  const HOST_ID = "snapcal-progress";

  // An ink pill, like the selection tool's hint (see DESIGN.md).
  const STYLES = `
    :host { all: initial; }
    ${global.SnapCal.theme.cssVariables(".pill")}
    .pill {
      position: fixed; top: 18px; left: 50%; transform: translateX(-50%); z-index: 2147483647;
      display: inline-flex; align-items: center; gap: 10px;
      max-width: calc(100vw - 32px); box-sizing: border-box;
      padding: 8px 14px 8px 11px; border-radius: var(--radius-lg);
      background: var(--primary); color: var(--on-primary);
      box-shadow: var(--shadow-lg);
      font: 600 14px/1.5 var(--font);
      -webkit-font-smoothing: antialiased;
      animation: enter 180ms ease-out;
    }
    .spinner {
      width: 13px; height: 13px; border-radius: 50%;
      border: 2px solid color-mix(in srgb, var(--on-primary) 22%, transparent); border-top-color: var(--accent);
      animation: spin 0.8s linear infinite;
    }
    button { font: inherit; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 5px; padding: 7px 10px; min-height: 44px; cursor: pointer; flex-shrink: 0; }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes enter { from { opacity: 0; transform: translate(-50%, -6px); } }
    @media (prefers-reduced-motion: reduce) {
      .pill { animation: none; }
      .spinner { animation: none; }
    }
  `;

  /**
   * Shows the pill until `close()` is called.
   * @param {string} message
   * @param {{ theme?: "system"|"light"|"dark", loading?: boolean, action?: { label: string, run: () => void } }} [options]
   * @returns {{ close: () => void }}
   */
  function showProgress(message, { theme = "system", loading = true, action } = {}) {
    document.getElementById(HOST_ID)?.remove();
    const host = document.createElement("div");
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = STYLES;
    const pill = document.createElement("div");
    pill.className = "pill";
    if (theme === "light" || theme === "dark") pill.dataset.theme = theme;
    pill.setAttribute("role", "status");
    pill.setAttribute("aria-busy", String(loading));
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    if (loading) pill.append(spinner);
    const text = document.createElement("span");
    text.textContent = message;
    pill.append(text);
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", () => {
        host.remove();
        action.run();
      });
      pill.append(button);
    }

    root.append(style, pill);
    document.documentElement.append(host);
    return { close: () => host.remove() };
  }

  /**
   * Runs a task with the pill on screen.
   * @template T
   * @param {string} message
   * @param {() => Promise<T>} task
   * @param {{ theme?: "system"|"light"|"dark" }} [options]
   * @returns {Promise<T>}
   */
  async function withProgress(message, task, options) {
    const progress = showProgress(message, options);
    try {
      return await task();
    } finally {
      progress.close();
    }
  }

  (global.SnapCal ??= {}).progress = { showProgress, withProgress };
})(globalThis);
