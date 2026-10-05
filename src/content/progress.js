/**
 * A small "working on it" pill shown at the top of the page while something
 * slow runs (reading text in an image). Lives in a closed shadow root.
 */
(function (global) {
  "use strict";

  const HOST_ID = "snapcal-progress";

  const STYLES = `
    :host { all: initial; }
    ${global.SnapCal.theme.cssVariables(".pill")}
    .pill {
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%); z-index: 2147483647;
      display: inline-flex; align-items: center; gap: 10px;
      padding: 9px 16px 9px 12px; border-radius: 999px;
      background: var(--surface); color: var(--text);
      border: 1px solid var(--hairline-strong); box-shadow: var(--shadow-lg);
      font: 500 13px/1.4 var(--font);
      animation: enter 180ms ease-out;
    }
    .spinner {
      width: 14px; height: 14px; border-radius: 50%;
      border: 2px solid var(--accent-soft); border-top-color: var(--accent);
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes enter { from { opacity: 0; transform: translate(-50%, -6px); } }
    @media (prefers-reduced-motion: reduce) {
      .pill { animation: none; }
      .spinner { animation-duration: 2.4s; }
    }
  `;

  /**
   * Shows the pill until `close()` is called.
   * @param {string} message
   * @param {{ theme?: "system"|"light"|"dark" }} [options]
   * @returns {{ close: () => void }}
   */
  function showProgress(message, { theme = "system" } = {}) {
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
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    pill.append(spinner, message);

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
