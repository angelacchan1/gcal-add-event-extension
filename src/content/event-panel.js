/**
 * The editable "Add to Google Calendar" card shown after a snap.
 *
 * Rendered in a closed shadow root so page CSS can't restyle it and page
 * scripts can't read it. All user/page text goes through textContent or
 * input.value, never innerHTML, so captured text can't inject markup.
 *
 * When the capture holds several events, the card pages through them and
 * can add them one at a time or all at once.
 */
(function (global) {
  "use strict";

  const { categories, dom, recurrence, timeZones, dateParser, calendarUrl } = global.SnapCal;
  const { el, svgIcon } = dom;
  const HOST_ID = "snapcal-event-panel";
  const DEFAULT_START_TIME = "09:00";
  const DEFAULT_DURATION_MINUTES = 60;

  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; }

    .card {
      color-scheme: light dark;
      --surface: light-dark(rgba(255, 255, 255, 0.96), rgba(13, 21, 40, 0.95));
      --surface-solid: light-dark(#ffffff, #0d1528);
      --surface-muted: light-dark(#f1f5fb, #16223d);
      --text: light-dark(#0f172a, #e6edf9);
      --text-muted: light-dark(#5b6b85, #94a3c0);
      --border: light-dark(#dde5f2, #22304f);
      --accent: light-dark(#2563eb, #60a5fa);
      --accent-strong: light-dark(#1d4ed8, #93c5fd);
      --accent-soft: light-dark(#e8f0fe, #172a4f);
      --focus: light-dark(rgba(37, 99, 235, 0.28), rgba(96, 165, 250, 0.35));
      --warn-bg: light-dark(#fff7e6, #3a2a0c);
      --warn-text: light-dark(#8a5300, #fcd34d);
      --info-bg: light-dark(#e8f0fe, #172a4f);
      --info-text: light-dark(#1d4ed8, #bfdbfe);
      --error-bg: light-dark(#fdecec, #3b1518);
      --error-text: light-dark(#b42318, #fca5a5);
      --good-bg: light-dark(#e7f6ee, #0e2e22);
      --good-text: light-dark(#067647, #6ce9a6);
      --shadow: light-dark(rgba(15, 35, 95, 0.35), rgba(0, 0, 0, 0.6));
      --cat-fitness: light-dark(#2a78d6, #3987e5);
      --cat-before-lunch: light-dark(#eb6834, #d95926);
      --cat-academic: light-dark(#1baf7a, #199e70);
      --cat-social: light-dark(#eda100, #c98500);
      --cat-work: light-dark(#e87ba4, #d55181);
      --cat-other: light-dark(#94a3b8, #64748b);

      position: fixed; top: 16px; right: 16px; z-index: 2147483647;
      width: min(420px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
      display: flex; flex-direction: column; overflow: hidden;
      background: var(--surface); color: var(--text);
      border: 1px solid var(--border); border-radius: 20px;
      box-shadow: 0 24px 60px -12px var(--shadow), 0 2px 6px rgba(15, 35, 95, 0.08);
      backdrop-filter: blur(16px) saturate(1.4);
      font: 14px/1.45 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      animation: enter 220ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
    }
    .card[data-theme="light"] { color-scheme: light; }
    .card[data-theme="dark"] { color-scheme: dark; }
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
      display: block; width: 100%; max-height: 120px; margin-top: 12px; object-fit: cover; object-position: top left;
      border-radius: 12px; border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.1);
      box-shadow: 0 6px 18px rgba(8, 20, 60, 0.35);
    }
    .pager {
      display: flex; align-items: center; gap: 6px; margin-top: 12px; padding: 4px;
      border-radius: 12px; background: rgba(255, 255, 255, 0.14);
    }
    .pager[hidden] { display: none; }
    .pager .icon-button { width: 28px; height: 28px; border-radius: 8px; }
    .pager .icon-button:disabled { opacity: 0.35; cursor: default; background: transparent; }
    .pager-label { flex: 1; font-size: 13px; font-weight: 600; text-align: center; }
    .pager-label .added { margin-left: 6px; font-size: 11px; font-weight: 700; color: #bbf7d0; }
    .text-button {
      padding: 4px 8px; border: 0; border-radius: 8px; background: transparent;
      color: rgba(255, 255, 255, 0.9); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
      text-decoration: underline; text-underline-offset: 2px;
    }
    .text-button:hover { background: rgba(255, 255, 255, 0.14); }

    form { display: grid; gap: 14px; padding: 16px; margin: 0; overflow-y: auto; }
    .notice { margin: 0; padding: 10px 12px; border-radius: 12px; font-size: 13px; }
    .notice.warn { background: var(--warn-bg); color: var(--warn-text); }
    .notice.info { background: var(--info-bg); color: var(--info-text); }
    .notice.good { background: var(--good-bg); color: var(--good-text); }
    .notice.error { background: var(--error-bg); color: var(--error-text); }
    .notice[hidden] { display: none; }

    .field { display: grid; gap: 6px; min-width: 0; }
    .label { font-size: 12px; font-weight: 600; color: var(--text-muted); letter-spacing: 0.01em; }
    input, textarea, select {
      width: 100%; min-width: 0; padding: 9px 12px; margin: 0;
      border: 1px solid var(--border); border-radius: 12px;
      background: var(--surface-solid); color: var(--text);
      font: inherit; font-size: 14px;
      transition: border-color 120ms, box-shadow 120ms;
    }
    select { padding-right: 8px; text-overflow: ellipsis; }
    input:hover, textarea:hover, select:hover { border-color: color-mix(in srgb, var(--accent) 35%, var(--border)); }
    input:focus, textarea:focus, select:focus, button:focus-visible {
      outline: none; border-color: var(--accent); box-shadow: 0 0 0 4px var(--focus);
    }
    input[aria-invalid="true"] { border-color: var(--error-text); }
    .title-input { font-size: 18px; font-weight: 600; letter-spacing: -0.01em; padding: 10px 12px; }
    textarea { min-height: 80px; resize: vertical; font-size: 13px; }

    .when { display: grid; grid-template-columns: 46px minmax(0, 1fr) 132px; gap: 8px; align-items: center; }
    .when .label { margin: 0; }
    form.all-day .when { grid-template-columns: 46px minmax(0, 1fr); }
    form.all-day .time-input, form.all-day .zone-field { display: none; }
    .row { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; align-items: center; }
    .row.split { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: end; }
    .row.split:has(.until-field[hidden]) { grid-template-columns: minmax(0, 1fr); }
    .row.split .until-field[hidden] { display: none; }
    .toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; white-space: nowrap; }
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

    footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 2px; flex-wrap: wrap; }
    .shortcut { font-size: 11px; color: var(--text-muted); }
    .actions { display: flex; gap: 8px; margin-left: auto; }
    .button {
      padding: 9px 14px; border: 0; border-radius: 12px;
      font: inherit; font-weight: 600; font-size: 14px; cursor: pointer; white-space: nowrap;
      transition: transform 80ms, background 120ms, box-shadow 120ms;
    }
    .button[hidden] { display: none; }
    .button:active { transform: scale(0.98); }
    .button.secondary { background: transparent; color: var(--text-muted); }
    .button.secondary:hover { background: var(--surface-muted); color: var(--text); }
    .button.tonal { background: var(--accent-soft); color: var(--accent-strong); }
    .button.tonal:hover { background: color-mix(in srgb, var(--accent-soft) 70%, var(--accent)); }
    .button.primary {
      background: linear-gradient(135deg, #1d4ed8, #2563eb 60%, #3b82f6); color: #ffffff;
      box-shadow: 0 6px 16px -4px rgba(37, 99, 235, 0.55);
    }
    .button.primary:hover { box-shadow: 0 8px 20px -4px rgba(37, 99, 235, 0.7); }
    .button:disabled { opacity: 0.6; cursor: progress; }
  `;

  const ICON_ATTRIBUTES =
    'width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const CALENDAR_ICON = `<svg ${ICON_ATTRIBUTES}><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 15 2 2 4-4"/></svg>`;
  const CLOSE_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M18 6 6 18M6 6l12 12"/></svg>`;
  const PREVIOUS_ICON = `<svg ${ICON_ATTRIBUTES}><path d="m15 18-6-6 6-6"/></svg>`;
  const NEXT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="m9 18 6-6-6-6"/></svg>`;

  const SOURCE_LABELS = { screenshot: "From your screenshot", highlight: "From highlighted text" };
  const isMac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform ?? navigator.platform);

  /**
   * Category picker: a radio group of chips with arrow-key support.
   * @param {string} selectedId
   */
  function createCategoryPicker(selectedId) {
    let value = categories.DEFAULT_CATEGORY_ID;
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

    /** @param {string} id */
    function setValue(id) {
      const valid = categories.isValidCategory(id) ? id : categories.DEFAULT_CATEGORY_ID;
      select(categories.CATEGORIES.findIndex((category) => category.id === valid));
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
    setValue(selectedId);
    return { element: group, getValue: () => value, setValue };
  }

  /**
   * Time zone menu: the zone the page named and the user's own zone first,
   * then every zone grouped by region.
   */
  function createTimeZoneSelect() {
    const browserZone = timeZones.browserTimeZone();
    const select = el("select", { "aria-label": "Time zone" });
    const suggested = el("optgroup", { label: "Suggested" });
    select.append(
      suggested,
      ...timeZones.groupedTimeZones().map((group) =>
        el(
          "optgroup",
          { label: group.region },
          group.zones.map((zone) => el("option", { value: zone.id }, [zone.label]))
        )
      )
    );

    /** @param {string} pageZone zone the event text named, or "" */
    function setValue(pageZone) {
      const choices = [];
      if (pageZone && pageZone !== browserZone) {
        choices.push(el("option", { value: pageZone }, [`From the page: ${timeZones.zoneLabel(pageZone)}`]));
      }
      choices.push(el("option", { value: browserZone }, [`Your time zone: ${timeZones.zoneLabel(browserZone)}`]));
      suggested.replaceChildren(...choices);
      select.value = pageZone || browserZone;
    }

    // "" means "the user's own zone", which keeps links in sync if they travel.
    const getValue = () => (select.value === browserZone ? "" : select.value);
    return { element: select, setValue, getValue };
  }

  /**
   * "Repeats" menu plus an optional end date. The menu's choices follow the
   * start date, like Google Calendar's ("Weekly on Friday").
   */
  function createRepeatControls() {
    const select = el("select", { "aria-label": "Repeats" });
    const until = el("input", { type: "date", "aria-label": "Repeat until (optional)" });
    let options = [];

    function render(chosenIndex) {
      select.replaceChildren(...options.map((option, index) => el("option", { value: String(index) }, [option.label])));
      select.value = String(Math.max(0, chosenIndex));
    }

    /**
     * @param {import("../lib/recurrence.js").RepeatRule|null} rule
     * @param {string} startIso
     */
    function setValue(rule, startIso) {
      options = recurrence.recurrenceOptions(startIso, rule);
      render(options.findIndex((option) => recurrence.samePattern(option.rule, rule, startIso)));
      until.value = rule?.until ?? "";
    }

    /** Keeps the same kind of repeat when the start date moves. */
    function followStartDate(startIso) {
      const current = getPattern();
      const kind = recurrence.kindOf(current);
      const presets = recurrence.recurrenceOptions(startIso, null);
      const presetIndex = presets.findIndex((option) => recurrence.kindOf(option.rule) === kind);
      if (presetIndex !== -1) {
        options = presets;
        render(presetIndex);
      } else {
        setValue(current && { ...current, until: until.value }, startIso);
      }
    }

    const getPattern = () => options[Number(select.value)]?.rule ?? null;

    /** @returns {import("../lib/recurrence.js").RepeatRule|null} */
    function getValue() {
      const pattern = getPattern();
      return pattern ? { ...pattern, until: until.value } : null;
    }

    return { select, until, setValue, followStartDate, getValue };
  }

  /**
   * Opens the card pre-filled with one or more drafts.
   *
   * @param {Array<import("../lib/event-parser.js").EventDraft & { category: string }>} drafts at least one
   * @param {Object} options
   * @param {"screenshot"|"highlight"} options.source
   * @param {boolean} options.foundText whether any text was captured
   * @param {boolean} [options.readFromImage] whether the text came from OCR
   * @param {string|null} [options.imageDataUrl] cropped screenshot to preview
   * @param {(import("../lib/event-parser.js").EventDraft & { category: string })|null} [options.combinedDraft]
   *   all the text read as one event, offered when several events were found
   * @param {"system"|"light"|"dark"} [options.theme]
   * @param {(events: object[]) => Promise<void>} options.onSubmit Throw to keep the card open and show the message.
   * @returns {Promise<void>} resolves when the card closes
   */
  function openEventPanel(
    drafts,
    { source, foundText, readFromImage = false, imageDataUrl = null, combinedDraft = null, theme = "system", onSubmit }
  ) {
    document.getElementById(HOST_ID)?.remove();

    return new Promise((resolve) => {
      let events = drafts.map((draft) => ({ ...draft, added: false }));
      let index = 0;

      const host = el("div", { id: HOST_ID });
      const root = host.attachShadow({ mode: "closed" });

      const fields = {
        title: el("input", {
          className: "title-input",
          type: "text",
          placeholder: "Event title",
          maxLength: 500,
          "aria-label": "Title",
        }),
        date: el("input", { type: "date", "aria-label": "Start date" }),
        startTime: el("input", { type: "time", className: "time-input", "aria-label": "Start time" }),
        endDate: el("input", { type: "date", "aria-label": "End date" }),
        endTime: el("input", { type: "time", className: "time-input", "aria-label": "End time" }),
        allDay: el("input", { type: "checkbox" }),
        location: el("input", { type: "text", placeholder: "Add location", maxLength: 500 }),
        details: el("textarea", { placeholder: "Add notes" }),
      };
      const timeZone = createTimeZoneSelect();
      const repeat = createRepeatControls();
      const categoryPicker = createCategoryPicker(categories.DEFAULT_CATEGORY_ID);

      const errorNotice = el("p", { className: "notice error", role: "alert", hidden: true });
      const statusNotice = el("p", { className: "notice good", role: "status", hidden: true });
      const submitButton = el("button", { className: "button primary", type: "submit" }, ["Add to Calendar"]);
      const addAllButton = el("button", { className: "button tonal", type: "button" });
      const cancelButton = el("button", { className: "button secondary", type: "button" }, ["Cancel"]);
      const closeButton = el("button", { className: "icon-button", type: "button", "aria-label": "Close" }, [
        svgIcon(CLOSE_ICON),
      ]);

      const previousButton = el(
        "button",
        { className: "icon-button", type: "button", "aria-label": "Previous event" },
        [svgIcon(PREVIOUS_ICON)]
      );
      const nextButton = el("button", { className: "icon-button", type: "button", "aria-label": "Next event" }, [
        svgIcon(NEXT_ICON),
      ]);
      const pagerLabel = el("span", { className: "pager-label", "aria-live": "polite" });
      const combineButton = el("button", { className: "text-button", type: "button", hidden: !combinedDraft }, [
        "Make it one event",
      ]);
      const pager = el("div", { className: "pager" }, [previousButton, pagerLabel, nextButton, combineButton]);

      const missingTextMessage =
        source === "highlight"
          ? "Couldn't read the highlighted text. Fill in the details below."
          : "Couldn't find any text in that area. Fill in the details below.";

      const field = (label, control, className = "field") =>
        el("label", { className }, [el("span", { className: "label" }, [label]), control]);
      const untilField = field("Until (optional)", repeat.until, "field until-field");
      const zoneField = el("div", { className: "field zone-field" }, [timeZone.element]);
      const notesDetails = el("details", { open: !foundText }, [el("summary", {}, ["Notes"]), fields.details]);

      const form = el("form", { noValidate: true }, [
        foundText ? null : el("p", { className: "notice warn" }, [missingTextMessage]),
        readFromImage
          ? el("p", { className: "notice info" }, ["Read from the image. Double-check the details."])
          : null,
        statusNotice,
        errorNotice,
        fields.title,
        el("div", { className: "when" }, [
          el("span", { className: "label" }, ["Starts"]),
          fields.date,
          fields.startTime,
          el("span", { className: "label" }, ["Ends"]),
          fields.endDate,
          fields.endTime,
        ]),
        el("div", { className: "row" }, [el("label", { className: "toggle" }, [fields.allDay, "All day"]), zoneField]),
        el("div", { className: "row split" }, [field("Repeats", repeat.select), untilField]),
        field("Location", fields.location),
        el("div", { className: "field" }, [el("span", { className: "label" }, ["Category"]), categoryPicker.element]),
        notesDetails,
        el("footer", {}, [
          el("span", { className: "shortcut" }, [isMac ? "⌘ Enter to add" : "Ctrl+Enter to add"]),
          el("div", { className: "actions" }, [cancelButton, addAllButton, submitButton]),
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
          : null,
        pager,
      ]);

      const card = el(
        "section",
        {
          className: "card",
          role: "dialog",
          "aria-labelledby": "snapcal-heading",
          "data-theme": theme === "system" ? undefined : theme,
        },
        [header, form]
      );

      root.append(el("style", { textContent: STYLES }), card);
      document.documentElement.append(host);

      // ---------- Reading and filling the form ----------

      let previousStart = { date: "", time: "" };

      function syncAllDay() {
        form.classList.toggle("all-day", fields.allDay.checked);
      }

      function syncRepeat() {
        untilField.hidden = !repeat.getValue();
      }

      function rememberStart() {
        previousStart = { date: fields.date.value, time: fields.startTime.value };
      }

      /** @param {object} event */
      function fill(event) {
        fields.title.value = event.title ?? "";
        fields.date.value = event.date ?? "";
        fields.startTime.value = event.startTime ?? "";
        fields.endDate.value = event.endDate || event.date || "";
        fields.endTime.value = event.endTime ?? "";
        fields.allDay.checked = Boolean(event.allDay);
        fields.location.value = event.location ?? "";
        fields.details.value = event.details ?? "";
        timeZone.setValue(event.timeZone ?? "");
        repeat.setValue(event.repeat ?? null, event.date ?? "");
        categoryPicker.setValue(event.category);
        fields.title.removeAttribute("aria-invalid");
        fields.date.removeAttribute("aria-invalid");
        syncAllDay();
        syncRepeat();
        rememberStart();
      }

      function readEvent() {
        const allDay = fields.allDay.checked;
        return {
          title: fields.title.value.trim(),
          date: fields.date.value,
          startTime: allDay ? "" : fields.startTime.value,
          endDate: fields.endDate.value || fields.date.value,
          endTime: allDay ? "" : fields.endTime.value,
          allDay,
          timeZone: allDay ? "" : timeZone.getValue(),
          location: fields.location.value.trim(),
          details: fields.details.value.trim(),
          repeat: repeat.getValue(),
          category: categoryPicker.getValue(),
        };
      }

      // ---------- Keeping dates consistent (like Google Calendar) ----------

      // Moving the start moves the end with it, so the event keeps its length.
      function onStartDateChange() {
        if (previousStart.date && fields.date.value && fields.endDate.value) {
          const shift = dateParser.daysBetween(previousStart.date, fields.date.value);
          fields.endDate.value = dateParser.addDays(fields.endDate.value, shift);
        } else if (fields.date.value && !fields.endDate.value) {
          fields.endDate.value = fields.date.value;
        }
        repeat.followStartDate(fields.date.value);
        syncRepeat();
        rememberStart();
      }

      function onStartTimeChange() {
        const { date, startTime, endDate, endTime } = readEvent();
        if (date && startTime && previousStart.time && endDate && endTime) {
          const length = dateParser.minutesBetween(previousStart.date || date, previousStart.time, endDate, endTime);
          const end = dateParser.shiftDateTime(date, startTime, Math.max(length, 0));
          fields.endDate.value = end.date;
          fields.endTime.value = end.time;
        } else if (date && startTime && !endTime) {
          const end = dateParser.shiftDateTime(date, startTime, DEFAULT_DURATION_MINUTES);
          fields.endDate.value = end.date;
          fields.endTime.value = end.time;
        }
        rememberStart();
      }

      function onAllDayChange() {
        if (!fields.allDay.checked && !fields.startTime.value) {
          fields.startTime.value = DEFAULT_START_TIME;
          fields.endTime.value = dateParser.addMinutes(DEFAULT_START_TIME, DEFAULT_DURATION_MINUTES);
          if (fields.date.value) fields.endDate.value = fields.date.value;
        }
        syncAllDay();
        rememberStart();
      }

      // ---------- Several events ----------

      const pendingEvents = () => events.filter((event) => !event.added);

      function syncPager() {
        const many = events.length > 1;
        pager.hidden = !many;
        previousButton.disabled = index === 0;
        nextButton.disabled = index === events.length - 1;
        pagerLabel.replaceChildren(`Event ${index + 1} of ${events.length}`);
        if (events[index].added) pagerLabel.append(el("span", { className: "added" }, ["✓ Added"]));
        const pendingCount = pendingEvents().length;
        addAllButton.hidden = !many || pendingCount < 2;
        addAllButton.textContent = `Add all ${pendingCount}`;
      }

      function saveCurrent() {
        events[index] = { ...events[index], ...readEvent() };
      }

      /** @param {number} nextIndex */
      function show(nextIndex) {
        index = nextIndex;
        fill(events[index]);
        showError("");
        syncPager();
      }

      function goTo(nextIndex) {
        if (nextIndex < 0 || nextIndex >= events.length) return;
        saveCurrent();
        statusNotice.hidden = true;
        show(nextIndex);
      }

      // ---------- Submitting ----------

      function showError(message) {
        errorNotice.textContent = message;
        errorNotice.hidden = !message;
      }

      function setBusy(busy) {
        submitButton.disabled = busy;
        addAllButton.disabled = busy;
      }

      function close() {
        document.removeEventListener("keydown", onKeyDown, true);
        host.remove();
        resolve();
      }

      /** @param {object} event */
      function markInvalidFields(event) {
        fields.title.setAttribute("aria-invalid", String(!event.title));
        fields.date.setAttribute("aria-invalid", String(!event.date));
      }

      /** @param {object} event without the card's own bookkeeping */
      const forCalendar = ({ added: _added, ...event }) => event;

      async function addCurrent() {
        const event = readEvent();
        markInvalidFields(event);
        setBusy(true);
        showError("");
        try {
          await onSubmit([event]);
          events[index] = { ...event, added: true };
          const next = events.findIndex((candidate) => !candidate.added);
          if (next === -1) return close();
          show(next);
          statusNotice.textContent = `Added “${event.title}”. ${pendingEvents().length} to go.`;
          statusNotice.hidden = false;
        } catch (error) {
          showError(error instanceof Error ? error.message : String(error));
        } finally {
          setBusy(false);
        }
      }

      async function addAll() {
        saveCurrent();
        const pending = events.flatMap((event, eventIndex) => (event.added ? [] : [{ event, eventIndex }]));
        // Check every event first so nothing opens until all of them are ready.
        for (const { event, eventIndex } of pending) {
          const problems = calendarUrl.validateEvent(event);
          if (problems.length > 0) {
            show(eventIndex);
            markInvalidFields(event);
            showError(problems.join(" "));
            return;
          }
        }
        setBusy(true);
        showError("");
        try {
          await onSubmit(pending.map(({ event }) => forCalendar(event)));
          close();
        } catch (error) {
          showError(error instanceof Error ? error.message : String(error));
        } finally {
          setBusy(false);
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
          addCurrent();
        }
      }

      fields.date.addEventListener("change", onStartDateChange);
      fields.startTime.addEventListener("change", onStartTimeChange);
      fields.allDay.addEventListener("change", onAllDayChange);
      repeat.select.addEventListener("change", syncRepeat);
      previousButton.addEventListener("click", () => goTo(index - 1));
      nextButton.addEventListener("click", () => goTo(index + 1));
      combineButton.addEventListener("click", () => {
        events = [{ ...combinedDraft, added: false }];
        combineButton.hidden = true;
        statusNotice.hidden = true;
        show(0);
      });
      addAllButton.addEventListener("click", addAll);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        addCurrent();
      });
      cancelButton.addEventListener("click", close);
      closeButton.addEventListener("click", close);
      document.addEventListener("keydown", onKeyDown, true);

      show(0);
      // Focus the first thing that still needs the user's attention.
      const firstEmptyField = [fields.title, fields.date].find((input) => !input.value);
      (firstEmptyField ?? submitButton).focus();
    });
  }

  (global.SnapCal ??= {}).eventPanel = { openEventPanel };
})(globalThis);
