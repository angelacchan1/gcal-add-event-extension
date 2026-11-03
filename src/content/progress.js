/**
 * A glass status pill shown at the top of the page while something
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
      padding: 8px 14px 8px 11px; border-radius: 999px;
      border: 1px solid var(--hairline-strong);
      background: var(--surface); color: var(--text);
      box-shadow: var(--shadow-lg);
      font: 600 14px/1.5 var(--font);
      -webkit-font-smoothing: antialiased;
      animation: enter 180ms ease-out;
    }
    .pill.prominent {
      top: clamp(80px, 16vh, 160px); width: min(480px, calc(100vw - 32px));
      min-height: 88px; padding: 22px 26px; gap: 18px; border-radius: 22px;
      border: 2px solid #4285f4; background: var(--surface);
      box-shadow: 0 12px 40px #0003; font-size: 20px; line-height: 1.4;
    }
    .pill.prominent .spinner { width: 28px; height: 28px; border-width: 3px; }
    @media (max-width: 480px) { .pill.prominent { padding: 18px 20px; font-size: 18px; } }
    .spinner {
      width: 13px; height: 13px; border-radius: 50%; flex-shrink: 0;
      border: 2px solid #4285f433; border-top-color: #4285f4;
      animation: spin 0.8s linear infinite;
    }
    .outcome-icon { display: grid; place-items: center; flex: none; width: 20px; height: 20px; border-radius: 50%; background: #137333; color: #fff; font-size: 13px; }
    .pill[data-state="error"] .outcome-icon { background: #b3261e; }
    @supports (backdrop-filter: blur(20px)) {
      .pill { background: color-mix(in srgb, var(--surface) 94%, transparent); -webkit-backdrop-filter: blur(20px) saturate(140%); backdrop-filter: blur(20px) saturate(140%); }
    }
    @media (prefers-reduced-transparency: reduce) {
      .pill { background: var(--surface); backdrop-filter: none; -webkit-backdrop-filter: none; }
    }
    @media (forced-colors: active) {
      .pill { background: Canvas; color: CanvasText; border-color: CanvasText; }
      .spinner { border-color: CanvasText; }
      .outcome-icon { background: Canvas; color: CanvasText; border: 1px solid CanvasText; }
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
   * @param {{ theme?: "system"|"light"|"dark", loading?: boolean, prominent?: boolean, action?: { label: string, run: () => void | Promise<void> } }} [options]
   * @returns {{ close: () => void, update: (message: string) => void, complete: (message: string, delay?: number) => void, fail: (message: string, delay?: number) => void }}
   */
  function showProgress(message, { theme = "system", loading = true, prominent = false, action } = {}) {
    document.getElementById(HOST_ID)?.remove();
    const host = global.SnapCal.dom.uiHost(HOST_ID);
    const root = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = STYLES;
    const pill = document.createElement("div");
    pill.className = prominent ? "pill prominent" : "pill";
    if (theme === "light" || theme === "dark") pill.dataset.theme = theme;
    pill.dataset.state = loading ? "loading" : "ready";
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    if (loading) pill.append(spinner);
    const text = document.createElement("span");
    text.setAttribute("role", "status");
    text.setAttribute("aria-live", "polite");
    text.setAttribute("aria-atomic", "true");
    text.textContent = message;
    let closeTimer;
    const close = () => {
      clearTimeout(closeTimer);
      host.remove();
    };
    const finish = (message, state, delay) => {
      clearTimeout(closeTimer);
      pill.dataset.state = state;
      spinner.className = "outcome-icon";
      spinner.textContent = state === "complete" ? "✓" : "!";
      if (!spinner.isConnected) pill.prepend(spinner);
      text.textContent = message;
      closeTimer = setTimeout(close, delay);
    };
    pill.append(text);
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        button.disabled = true;
        try {
          await action.run();
          close();
        } catch (error) {
          finish(error?.message || "Couldn’t complete the action. Try again.", "error", 6500);
          button.disabled = false;
        }
      });
      pill.append(button);
    }

    root.append(style, pill);
    document.documentElement.append(host);
    return {
      close,
      update(message) {
        clearTimeout(closeTimer);
        pill.dataset.state = "loading";
        spinner.className = "spinner";
        spinner.textContent = "";
        if (!spinner.isConnected) pill.prepend(spinner);
        text.textContent = message;
      },
      complete: (message, delay = 1600) => finish(message, "complete", delay),
      fail: (message, delay = 6500) => finish(message, "error", delay),
    };
  }

  /**
   * Runs a task with the pill on screen.
   * @template T
   * @param {string} message
   * @param {(progress: ReturnType<typeof showProgress>) => Promise<T>} task
   * @param {{ theme?: "system"|"light"|"dark", successMessage?: string }} [options]
   * @returns {Promise<T>}
   */
  async function withProgress(message, task, options) {
    const progress = showProgress(message, options);
    try {
      const result = await task(progress);
      progress.complete(options?.successMessage || "Ready");
      return result;
    } catch (error) {
      progress.fail(error?.message || "Something went wrong. Try again.");
      throw error;
    }
  }

  (global.SnapCal ??= {}).progress = { showProgress, withProgress };
})(globalThis);
