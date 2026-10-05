/**
 * The editable "Add to Google Calendar" card shown after a snap.
 *
 * Rendered in a closed shadow root so page CSS can't restyle it and page
 * scripts can't read it. All user/page text goes through textContent or
 * input.value, never innerHTML, so captured text can't inject markup.
 */
(function (global) {
  "use strict";

  const { categories, dom } = global.SnapCal;
  const { el, svgIcon } = dom;
  const HOST_ID = "snapcal-event-panel";

  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; }

    .card {
      --surface: rgba(255, 255, 255, 0.96); --surface-solid: #ffffff; --surface-muted: #f1f5fb;
      --text: #0f172a; --text-muted: #5b6b85; --border: #dde5f2;
      --accent: #2563eb; --accent-strong: #1d4ed8; --accent-soft: #e8f0fe; --accent-text: #ffffff;
      --focus: rgba(37, 99, 235, 0.28);
      --warn-bg: #fff7e6; --warn-text: #8a5300; --error-bg: #fdecec; --error-text: #b42318;
      --cat-fitness: #2a78d6; --cat-before-lunch: #eb6834; --cat-academic: #1baf7a;
      --cat-social: #eda100; --cat-work: #e87ba4; --cat-other: #94a3b8;

      position: fixed; top: 16px; right: 16px; z-index: 2147483647;
      width: min(384px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
      display: flex; flex-direction: column; overflow: hidden;
      background: var(--surface); color: var(--text);
      border: 1px solid var(--border); border-radius: 20px;
      box-shadow: 0 24px 60px -12px rgba(15, 35, 95, 0.35), 0 2px 6px rgba(15, 35, 95, 0.08);
      backdrop-filter: blur(16px) saturate(1.4);
      font: 14px/1.45 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      animation: enter 220ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
    }
    @media (prefers-color-scheme: dark) {
      .card {
        --surface: rgba(13, 21, 40, 0.95); --surface-solid: #0d1528; --surface-muted: #16223d;
        --text: #e6edf9; --text-muted: #94a3c0; --border: #22304f;
        --accent: #60a5fa; --accent-strong: #93c5fd; --accent-soft: #172a4f; --accent-text: #0b1220;
        --focus: rgba(96, 165, 250, 0.35);
        --warn-bg: #3a2a0c; --warn-text: #fcd34d; --error-bg: #3b1518; --error-text: #fca5a5;
        --cat-fitness: #3987e5; --cat-before-lunch: #d95926; --cat-academic: #199e70;
        --cat-social: #c98500; --cat-work: #d55181; --cat-other: #64748b;
      }
    }
    @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
    @keyframes enter { from { opacity: 0; transform: translateY(-10px) scale(0.98); } to { opacity: 1; transform: none; } }

    header {
      position: relative; padding: 16px 16px 14px; color: #ffffff;
      background:
        radial-gradient(120% 140% at 100% 0%, rgba(56, 189, 248, 0.55) 0%, transparent 55%),
        linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 55%, #2563eb 100%);
    }
    .header-row { display: flex; align-items: center; gap: 10px; }
    .badge {
      display: grid; place-items: center; width: 32px; height: 32px; flex: none;
      border-radius: 10px; background: rgba(255, 255, 255, 0.16); border: 1px solid rgba(255, 255, 255, 0.25);
    }
    .heading { flex: 1; min-width: 0; }
    h2 { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.01em; }
    .source { margin: 1px 0 0; font-size: 12px; color: rgba(255, 255, 255, 0.78); }
    .icon-button {
      display: grid; place-items: center; width: 32px; height: 32px; padding: 0;
      border: 0; border-radius: 10px; background: transparent; color: rgba(255, 255, 255, 0.85); cursor: pointer;
    }
    .icon-button:hover { background: rgba(255, 255, 255, 0.14); color: #ffffff; }
    .preview {
      display: block; width: 100%; max-height: 132px; margin-top: 12px; object-fit: cover; object-position: top left;
      border-radius: 12px; border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.1);
      box-shadow: 0 6px 18px rgba(8, 20, 60, 0.35);
    }

    form { display: grid; gap: 14px; padding: 16px; margin: 0; overflow-y: auto; }
    .notice { margin: 0; padding: 10px 12px; border-radius: 12px; font-size: 13px; }
    .notice.warn { background: var(--warn-bg); color: var(--warn-text); }
    .notice.error { background: var(--error-bg); color: var(--error-text); }
    .notice[hidden] { display: none; }

    .field { display: grid; gap: 6px; }
    .label { font-size: 12px; font-weight: 600; color: var(--text-muted); letter-spacing: 0.01em; }
    input, textarea {
      width: 100%; padding: 9px 12px; margin: 0;
      border: 1px solid var(--border); border-radius: 12px;
      background: var(--surface-solid); color: var(--text);
      font: inherit; font-size: 14px; color-scheme: light dark;
      transition: border-color 120ms, box-shadow 120ms;
    }
    input:hover, textarea:hover { border-color: color-mix(in srgb, var(--accent) 35%, var(--border)); }
    input:focus, textarea:focus, button:focus-visible {
      outline: none; border-color: var(--accent); box-shadow: 0 0 0 4px var(--focus);
    }
    input:disabled { opacity: 0.45; }
    input[aria-invalid="true"] { border-color: var(--error-text); }
    .title-input { font-size: 18px; font-weight: 600; letter-spacing: -0.01em; padding: 10px 12px; }
    textarea { min-height: 80px; resize: vertical; font-size: 13px; }

    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; width: fit-content; }
    .toggle input { width: 16px; height: 16px; accent-color: var(--accent); }

    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px;
      border: 1px solid var(--border); border-radius: 999px; background: var(--surface-solid);
      color: var(--text); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
      transition: background 120ms, border-color 120ms, color 120ms;
    }
    .chip:hover { border-color: var(--accent); }
    .chip[aria-checked="true"] { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
    .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }

    details summary { cursor: pointer; font-size: 12px; font-weight: 600; color: var(--text-muted); }
    details[open] summary { margin-bottom: 8px; }

    footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 2px; }
    .shortcut { font-size: 11px; color: var(--text-muted); }
    .actions { display: flex; gap: 8px; }
    .button {
      padding: 9px 16px; border: 0; border-radius: 12px;
      font: inherit; font-weight: 600; font-size: 14px; cursor: pointer;
      transition: transform 80ms, background 120ms, box-shadow 120ms;
    }
    .button:active { transform: scale(0.98); }
    .button.secondary { background: transparent; color: var(--text-muted); }
    .button.secondary:hover { background: var(--surface-muted); color: var(--text); }
    .button.primary {
      background: linear-gradient(135deg, #1d4ed8, #2563eb 60%, #3b82f6); color: #ffffff;
      box-shadow: 0 6px 16px -4px rgba(37, 99, 235, 0.55);
    }
    .button.primary:hover { box-shadow: 0 8px 20px -4px rgba(37, 99, 235, 0.7); }
    .button:disabled { opacity: 0.6; cursor: progress; }
  `;

  const CALENDAR_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3"/>' +
    '<path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 15 2 2 4-4"/></svg>';
  const CLOSE_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  const SOURCE_LABELS = { screenshot: "From your screenshot", highlight: "From highlighted text" };

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  /**
   * Category picker: a radio group of chips with arrow-key support.
   * @param {string} selectedId
   * @returns {{ element: HTMLElement, getValue: () => string }}
   */
  function createCategoryPicker(selectedId) {
    let value = categories.isValidCategory(selectedId) ? selectedId : categories.DEFAULT_CATEGORY_ID;
    const group = el("div", { className: "chips", role: "radiogroup", "aria-label": "Category" });

    const chips = categories.CATEGORIES.map((category) =>
      el("button", { type: "button", className: "chip", role: "radio" }, [
        el("span", { className: "dot", style: { background: `var(--cat-${category.id})` } }),
        category.label,
      ])
    );

    function select(index, { focus = false } = {}) {
      value = categories.CATEGORIES[index].id;
      chips.forEach((chip, chipIndex) => {
        const checked = chipIndex === index;
        chip.setAttribute("aria-checked", String(checked));
        chip.tabIndex = checked ? 0 : -1;
      });
      if (focus) chips[index].focus();
    }

    chips.forEach((chip, index) => {
      chip.addEventListener("click", () => select(index));
      chip.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        select((index + step + chips.length) % chips.length, { focus: true });
      });
    });

    group.append(...chips);
    select(categories.CATEGORIES.findIndex((category) => category.id === value));
    return { element: group, getValue: () => value };
  }

  /**
   * Opens the card pre-filled with a draft.
   *
   * @param {import("../lib/event-parser.js").EventDraft & { category: string }} draft
   * @param {Object} options
   * @param {"screenshot"|"highlight"} options.source
   * @param {boolean} options.foundText whether any text was captured
   * @param {string|null} [options.imageDataUrl] cropped screenshot to preview
   * @param {(event: object) => Promise<void>} options.onSubmit Throw to keep the card open and show the message.
   * @returns {Promise<void>} resolves when the card closes
   */
  function openEventPanel(draft, { source, foundText, imageDataUrl = null, onSubmit }) {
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
          maxLength: 500,
          "aria-label": "Title",
        }),
        date: el("input", { type: "date", value: draft.date }),
        startTime: el("input", { type: "time", value: draft.startTime }),
        endTime: el("input", { type: "time", value: draft.endTime }),
        allDay: el("input", { type: "checkbox", checked: draft.allDay }),
        location: el("input", { type: "text", value: draft.location, placeholder: "Add location", maxLength: 500 }),
        details: el("textarea", { value: draft.details, placeholder: "Add notes" }),
      };
      const categoryPicker = createCategoryPicker(draft.category);

      const errorNotice = el("p", { className: "notice error", role: "alert", hidden: true });
      const submitButton = el("button", { className: "button primary", type: "submit" }, ["Add to Calendar"]);
      const cancelButton = el("button", { className: "button secondary", type: "button" }, ["Cancel"]);
      const closeButton = el("button", { className: "icon-button", type: "button", "aria-label": "Close" }, [
        svgIcon(CLOSE_ICON),
      ]);

      const missingTextMessage =
        source === "highlight"
          ? "Couldn't read the highlighted text. Fill in the details below."
          : "No readable text in that area (reading text inside images isn't supported yet). Fill in the details below.";

      const field = (label, control) =>
        el("label", { className: "field" }, [el("span", { className: "label" }, [label]), control]);

      const form = el("form", { noValidate: true }, [
        foundText ? "" : el("p", { className: "notice warn" }, [missingTextMessage]),
        errorNotice,
        fields.title,
        el("div", { className: "row" }, [
          field("Date", fields.date),
          el("div", { className: "field" }, [
            el("span", { className: "label" }, [" "]),
            el("label", { className: "toggle" }, [fields.allDay, "All day"]),
          ]),
        ]),
        el("div", { className: "row" }, [field("Start", fields.startTime), field("End", fields.endTime)]),
        field("Location", fields.location),
        el("div", { className: "field" }, [el("span", { className: "label" }, ["Category"]), categoryPicker.element]),
        el("details", { open: !foundText }, [el("summary", {}, ["Notes"]), fields.details]),
        el("footer", {}, [
          el("span", { className: "shortcut" }, [isMac ? "⌘ Enter to add" : "Ctrl+Enter to add"]),
          el("div", { className: "actions" }, [cancelButton, submitButton]),
        ]),
      ]);

      const header = el("header", {}, [
        el("div", { className: "header-row" }, [
          el("span", { className: "badge" }, [svgIcon(CALENDAR_ICON)]),
          el("div", { className: "heading" }, [
            el("h2", { id: "snapcal-heading" }, ["Add to Google Calendar"]),
            el("p", { className: "source" }, [SOURCE_LABELS[source] ?? ""]),
          ]),
          closeButton,
        ]),
        imageDataUrl
          ? el("img", { className: "preview", src: imageDataUrl, alt: "Screenshot of the selected area" })
          : "",
      ]);

      const card = el("section", { className: "card", role: "dialog", "aria-labelledby": "snapcal-heading" }, [
        header,
        form,
      ]);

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
          category: categoryPicker.getValue(),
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

      // Capture phase so page shortcuts don't swallow Esc / Cmd+Enter while the card is open.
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
      const firstEmptyField = [fields.title, fields.date].find((input) => !input.value);
      (firstEmptyField ?? submitButton).focus();
    });
  }

  (global.SnapCal ??= {}).eventPanel = { openEventPanel };
})(globalThis);
