/**
 * The editable "Add to Google Calendar" card shown after a snap.
 *
 * Rendered in a closed shadow root so page CSS can't restyle it and page
 * scripts can't read it. All user/page text goes through textContent or
 * input.value, never innerHTML, so captured text can't inject markup.
 */
(function (global) {
  "use strict";

  const HOST_ID = "snapcal-event-panel";

  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; }

    .card {
      --surface: #ffffff; --surface-muted: #f1f3f4; --text: #1f1f1f; --text-muted: #5f6368;
      --border: #dadce0; --accent: #1a73e8; --accent-hover: #1765cc; --accent-text: #ffffff;
      --warn-bg: #fef7e0; --warn-text: #7a4f01; --error-bg: #fce8e6; --error-text: #a50e0e;
      --focus: rgba(26, 115, 232, 0.35);

      position: fixed; top: 16px; right: 16px; z-index: 2147483647;
      width: min(360px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto;
      background: var(--surface); color: var(--text);
      border: 1px solid var(--border); border-radius: 16px;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.22);
      font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      animation: enter 160ms ease-out;
    }
    @media (prefers-color-scheme: dark) {
      .card {
        --surface: #202124; --surface-muted: #303134; --text: #e8eaed; --text-muted: #9aa0a6;
        --border: #3c4043; --accent: #8ab4f8; --accent-hover: #aecbfa; --accent-text: #202124;
        --warn-bg: #3d3214; --warn-text: #fdd663; --error-bg: #3c1f1e; --error-text: #f6aea9;
        --focus: rgba(138, 180, 248, 0.4);
      }
    }
    @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
    @keyframes enter { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }

    header {
      display: flex; align-items: center; gap: 10px;
      padding: 14px 16px 10px; border-bottom: 1px solid var(--border);
    }
    .badge {
      display: grid; place-items: center; width: 28px; height: 28px; flex: none;
      border-radius: 8px; background: var(--accent); color: var(--accent-text);
    }
    h2 { margin: 0; font-size: 15px; font-weight: 600; flex: 1; }
    .icon-button {
      display: grid; place-items: center; width: 30px; height: 30px; padding: 0;
      border: 0; border-radius: 50%; background: transparent; color: var(--text-muted); cursor: pointer;
    }
    .icon-button:hover { background: var(--surface-muted); }

    form { display: grid; gap: 12px; padding: 14px 16px 16px; margin: 0; }
    .notice { margin: 0; padding: 9px 11px; border-radius: 8px; font-size: 13px; }
    .notice.warn { background: var(--warn-bg); color: var(--warn-text); }
    .notice.error { background: var(--error-bg); color: var(--error-text); }
    .notice[hidden] { display: none; }

    label { display: grid; gap: 4px; font-size: 12px; font-weight: 500; color: var(--text-muted); }
    input, textarea {
      width: 100%; padding: 8px 10px; margin: 0;
      border: 1px solid var(--border); border-radius: 8px;
      background: var(--surface); color: var(--text);
      font: inherit; font-size: 14px; color-scheme: light dark;
    }
    input:focus, textarea:focus, button:focus-visible {
      outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--focus);
    }
    input:disabled { opacity: 0.45; }
    input[aria-invalid="true"] { border-color: var(--error-text); }
    .title-input { font-size: 17px; font-weight: 500; padding: 9px 10px; }
    textarea { min-height: 76px; resize: vertical; font-size: 13px; }

    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .toggle { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; width: fit-content; }
    .toggle input { width: 16px; height: 16px; accent-color: var(--accent); }

    details summary { cursor: pointer; font-size: 12px; font-weight: 500; color: var(--text-muted); }
    details[open] summary { margin-bottom: 6px; }

    footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 4px; }
    .shortcut { font-size: 11px; color: var(--text-muted); }
    .actions { display: flex; gap: 8px; }
    .button {
      padding: 8px 16px; border: 0; border-radius: 999px;
      font: inherit; font-weight: 500; font-size: 14px; cursor: pointer;
    }
    .button.secondary { background: transparent; color: var(--accent); }
    .button.secondary:hover { background: var(--surface-muted); }
    .button.primary { background: var(--accent); color: var(--accent-text); }
    .button.primary:hover { background: var(--accent-hover); }
    .button:disabled { opacity: 0.6; cursor: progress; }
  `;

  const CALENDAR_ICON =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/>' +
    '<path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  const CLOSE_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  /**
   * Small element factory to keep DOM construction readable.
   * @param {string} tag
   * @param {Record<string, any>} [props]
   * @param {(Node|string)[]} [children]
   */
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "dataset") Object.assign(node.dataset, value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }

  /** Static, trusted SVG markup only. Never pass page content here. */
  function svgIcon(markup) {
    const wrapper = document.createElement("span");
    wrapper.innerHTML = markup;
    return wrapper.firstElementChild;
  }

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  /**
   * Opens the panel pre-filled with a draft.
   *
   * @param {import("../lib/event-parser.js").EventDraft} draft
   * @param {Object} options
   * @param {boolean} options.foundText whether any text was captured
   * @param {(event: import("../lib/event-parser.js").EventDraft) => Promise<void>} options.onSubmit
   *        Throw to keep the panel open and show the error message.
   * @returns {Promise<void>} resolves when the panel closes
   */
  function openEventPanel(draft, { foundText, onSubmit }) {
    document.getElementById(HOST_ID)?.remove();

    return new Promise((resolve) => {
      const host = el("div", { id: HOST_ID });
      const root = host.attachShadow({ mode: "closed" });

      const fields = {
        title: el("input", {
          className: "title-input",
          type: "text",
          value: draft.title,
          placeholder: "Event title",
          required: true,
          maxLength: 500,
        }),
        date: el("input", { type: "date", value: draft.date, required: true }),
        startTime: el("input", { type: "time", value: draft.startTime }),
        endTime: el("input", { type: "time", value: draft.endTime }),
        allDay: el("input", { type: "checkbox", checked: draft.allDay }),
        location: el("input", { type: "text", value: draft.location, placeholder: "Add location", maxLength: 500 }),
        details: el("textarea", { value: draft.details, placeholder: "Add notes" }),
      };

      const errorNotice = el("p", { className: "notice error", role: "alert", hidden: true });
      const submitButton = el("button", { className: "button primary", type: "submit" }, ["Add to Calendar"]);
      const cancelButton = el("button", { className: "button secondary", type: "button" }, ["Cancel"]);
      const closeButton = el("button", { className: "icon-button", type: "button", "aria-label": "Close" }, [
        svgIcon(CLOSE_ICON),
      ]);

      const form = el("form", { noValidate: true }, [
        foundText
          ? ""
          : el("p", { className: "notice warn" }, [
              "No readable text in that area (text inside images isn't supported yet). Fill in the details below.",
            ]),
        errorNotice,
        el("label", {}, ["Title", fields.title]),
        el("label", {}, ["Date", fields.date]),
        el("label", { className: "toggle" }, [fields.allDay, "All day"]),
        el("div", { className: "row" }, [
          el("label", {}, ["Start", fields.startTime]),
          el("label", {}, ["End", fields.endTime]),
        ]),
        el("label", {}, ["Location", fields.location]),
        el("details", { open: !foundText }, [el("summary", {}, ["Notes (captured text)"]), fields.details]),
        el("footer", {}, [
          el("span", { className: "shortcut" }, [isMac ? "⌘ Enter to add" : "Ctrl+Enter to add"]),
          el("div", { className: "actions" }, [cancelButton, submitButton]),
        ]),
      ]);

      const card = el(
        "section",
        { className: "card", role: "dialog", "aria-modal": "false", "aria-labelledby": "snapcal-heading" },
        [
          el("header", {}, [
            el("span", { className: "badge" }, [svgIcon(CALENDAR_ICON)]),
            el("h2", { id: "snapcal-heading" }, ["Add to Google Calendar"]),
            closeButton,
          ]),
          form,
        ]
      );

      root.append(el("style", { textContent: STYLES }), card);
      document.documentElement.append(host);

      function syncAllDay() {
        fields.startTime.disabled = fields.allDay.checked;
        fields.endTime.disabled = fields.allDay.checked;
      }

      function showError(message) {
        errorNotice.textContent = message;
        errorNotice.hidden = !message;
      }

      function readEvent() {
        return {
          title: fields.title.value.trim(),
          date: fields.date.value,
          startTime: fields.startTime.value,
          endTime: fields.endTime.value,
          allDay: fields.allDay.checked,
          location: fields.location.value.trim(),
          details: fields.details.value.trim(),
        };
      }

      function close() {
        document.removeEventListener("keydown", onKeyDown, true);
        host.remove();
        resolve();
      }

      async function submit() {
        const event = readEvent();
        fields.title.setAttribute("aria-invalid", String(!event.title));
        fields.date.setAttribute("aria-invalid", String(!event.date));

        submitButton.disabled = true;
        showError("");
        try {
          await onSubmit(event);
          close();
        } catch (error) {
          showError(error instanceof Error ? error.message : String(error));
          submitButton.disabled = false;
        }
      }

      // Listen on the document in capture phase so page shortcuts don't
      // swallow Esc / Cmd+Enter while the panel is open.
      function onKeyDown(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.stopPropagation();
          submit();
        }
      }

      fields.allDay.addEventListener("change", () => {
        syncAllDay();
        if (!fields.allDay.checked && !fields.startTime.value) {
          fields.startTime.value = "09:00";
          fields.endTime.value = "10:00";
        }
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        submit();
      });
      cancelButton.addEventListener("click", close);
      closeButton.addEventListener("click", close);
      document.addEventListener("keydown", onKeyDown, true);

      syncAllDay();
      // Focus the first thing that still needs the user's attention.
      const firstEmptyField = [fields.title, fields.date].find((field) => !field.value);
      (firstEmptyField ?? submitButton).focus();
    });
  }

  (global.SnapCal ??= {}).eventPanel = { openEventPanel };
})(globalThis);
