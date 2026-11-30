/**
 * The editable "Add to Google Calendar" card shown after a snap.
 *
 * Rendered in a closed shadow root so page CSS can't restyle it and page
 * scripts can't read it. All user/page text goes through textContent or
 * input.value, never innerHTML, so captured text can't inject markup.
 *
 * When the capture holds several events, the card pages through them and
 * can add them one at a time or all at once. It also summarizes the event in
 * plain English, warns about events already added and calendar conflicts,
 * marks fields the text left unsure (with the other dates and times it
 * mentions), lets you drag the Starts/Ends labels to change times, adds a
 * travel block for addresses, shares the event as a link or QR code, and can
 * be dragged aside. With one-click add, it picks the calendar and color.
 */
(function (global) {
  "use strict";

  const { categories, dom, recurrence, timeZones, dateParser, calendarUrl, eventSummary, cardWidgets, eventParser } =
    global.SnapCal;
  // Optional helpers: pages that don't load them simply don't show those parts.
  const { alternatives, travel, reminders, googleCalendar } = global.SnapCal;

  // This file runs again for every snap. Close a card a previous run left open, so its
  // keyboard shortcuts can't act on an event that's no longer on screen.
  global.SnapCal.eventPanel?.closeOpenPanel?.();
  let closeActive = null;
  const { el, svgIcon } = dom;
  const HOST_ID = "snapcal-event-panel";
  const DEFAULT_START_TIME = "09:00";
  const DEFAULT_DURATION_MINUTES = 60;
  const VIEWPORT_MARGIN_PX = 8;
  const MS_PER_DAY = 86_400_000;
  const DUPLICATE_CHECK_DELAY_MS = 250;
  const CONFLICT_CHECK_DELAY_MS = 450;
  // The opening animation is over by then (the last field starts at most 10 steps in).
  const ENTRANCE_MS = 700;
  // Parser guesses ("6-8" → PM) stop applying once the user edits these fields.
  const FIELDS_BY_CHECK = { startTime: ["startTime", "endTime"], date: ["date", "endDate"] };

  // Quiet and precise: white surfaces, hairline borders, Geist type with mono labels, an ink
  // button, and one sky-blue accent for what's selected or in focus (see DESIGN.md).
  const STYLES = `
    :host { all: initial; }
    /* Shared website treatment: readable labels, rounded fields, blue actions. */

    * { box-sizing: border-box; }
    ${global.SnapCal.theme.cssVariables(".card")}

    .card {
      position: fixed; top: 16px; right: 16px; z-index: 2147483647;
      width: min(420px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
      display: flex; flex-direction: column; overflow: hidden;
      /* Frosted glass over the page, mostly black and white; Google blue only as the top stripe. */
      background: color-mix(in srgb, var(--surface) 84%, transparent); color: var(--text);
      -webkit-backdrop-filter: saturate(180%) blur(24px); backdrop-filter: saturate(180%) blur(24px);
      border: 1px solid var(--hairline-strong); border-radius: var(--radius-xl);
      box-shadow: none;
      font: 400 14px/1.45 var(--font);
      -webkit-font-smoothing: antialiased;
      animation: spring-in 180ms cubic-bezier(0.22, 1, 0.36, 1);
      transform-origin: top right;
    }
    .card::before {
      content: none;
    }
    /* Fields arrive one after another as the card opens. */
    .card.entering form > * { animation: field-in 340ms cubic-bezier(0.2, 0.9, 0.3, 1.1) backwards; animation-delay: calc(min(var(--i, 0), 10) * 22ms + 60ms); }
    @keyframes spring-in { from { opacity: 0; transform: scale(0.98); } }
    @keyframes field-in { from { opacity: 0; transform: translateY(6px); filter: blur(2px); } }
    .card.embedded {
      position: relative; top: auto; right: auto; z-index: auto;
      width: 100%; max-height: none; animation: none; box-shadow: none;
    }
    .card.embedded header { cursor: default; }
    .card input:focus-visible, .card textarea:focus-visible, .card select:focus-visible {
      outline: 2px solid var(--accent-strong); outline-offset: 2px;
    }
    .card button { transition: background 160ms, box-shadow 160ms; }
    @media (prefers-reduced-motion: reduce) { .card, .card.entering form > * { animation: none; } }

    /* Small labels: mono, uppercase, and muted. */
    .label, .checks-title, details summary, .shortcut {
      font: 500 10.5px/1.3 var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase;
      color: var(--text-muted);
    }

    /* ---------- Header ---------- */
    header {
      position: relative;
      padding: 14px 14px 12px 16px;
      border-bottom: 1px solid var(--hairline);
      cursor: grab; touch-action: none;
    }
    .card.moving, .card.moving header { cursor: grabbing; user-select: none; }
    .header-row { display: flex; align-items: center; gap: 10px; }
    .badge {
      display: grid; place-items: center; width: 30px; height: 30px; flex: none;
      border-radius: var(--radius-md); background: var(--primary); color: var(--on-primary);
    }
    .badge svg { width: 16px; height: 16px; }
    .heading { flex: 1; min-width: 0; display: grid; gap: 5px; }
    h2 {
      display: flex; align-items: center; gap: 7px; margin: 0;
      font: 500 10.5px/1.3 var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase;
      color: var(--text-secondary);
    }
    h2::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
    .badges { display: flex; flex-wrap: wrap; gap: 4px; }
    .badge-chip {
      display: inline-flex; align-items: center; gap: 5px; padding: 1px 7px; border-radius: var(--radius-sm);
      border: 1px solid var(--hairline-strong); background: var(--surface);
      font-size: 11.5px; font-weight: 500; color: var(--text-secondary);
    }
    .badge-chip svg { width: 12px; height: 12px; color: var(--text-muted); }
    .icon-button {
      display: grid; place-items: center; width: 30px; height: 30px; padding: 0;
      border: 0; border-radius: var(--radius-md); background: transparent; color: var(--text-muted); cursor: pointer;
      transition: background 120ms, color 120ms;
    }
    .icon-button:hover { background: var(--surface-muted); color: var(--text); }
    .icon-button svg { width: 17px; height: 17px; }
    .preview {
      display: block; width: 100%; max-height: 120px; margin-top: 12px; object-fit: cover; object-position: top left;
      border-radius: var(--radius-md); border: 1px solid var(--hairline-strong); background: var(--surface-muted);
    }
    .pager {
      display: flex; align-items: center; gap: 4px; margin-top: 12px; padding: 3px;
      border-radius: var(--radius-md); border: 1px solid var(--hairline); background: var(--surface-muted);
    }
    .pager[hidden] { display: none; }
    .pager .icon-button { width: 28px; height: 28px; border-radius: var(--radius-sm); }
    .pager .icon-button:hover { background: var(--surface); }
    .pager .icon-button:disabled { opacity: 0.35; cursor: default; background: transparent; }
    .pager-label {
      flex: 1; font-size: 12.5px; font-weight: 500; text-align: center; color: var(--text);
      font-variant-numeric: tabular-nums;
    }
    .pager-label .added { margin-left: 6px; font: 500 10.5px/1 var(--font-mono); letter-spacing: 0.06em; text-transform: uppercase; color: var(--good-text); }
    .text-button {
      padding: 4px 8px; border: 0; border-radius: var(--radius-sm); background: transparent;
      color: var(--accent-strong); font: inherit; font-size: 12px; font-weight: 550; cursor: pointer;
    }
    .text-button:hover { background: var(--surface); text-decoration: underline; text-underline-offset: 2px; }

    /* ---------- Form ---------- */
    /* Rows keep their height and the form scrolls (in a short window, grid rows would otherwise squeeze the fields). */
    form { display: grid; grid-auto-rows: max-content; gap: 14px; padding: 16px 16px 0; margin: 0; overflow-y: auto; container: card-form / inline-size; }
    form[hidden] { display: none; }
    form.slide-next { animation: slide-next 200ms ease-out; }
    form.slide-previous { animation: slide-previous 200ms ease-out; }
    @keyframes slide-next { from { opacity: 0.2; transform: translateX(12px); } }
    @keyframes slide-previous { from { opacity: 0.2; transform: translateX(-12px); } }

    .notice {
      margin: 0; padding: 9px 12px; border-radius: var(--radius-md); font-size: 13px;
      border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
    }
    .notice.warn { background: var(--warn-bg); color: var(--warn-text); }
    .notice.info { background: var(--accent-softer); color: var(--on-accent-soft); }
    .notice.good { background: var(--good-bg); color: var(--good-text); }
    .notice.error { background: var(--error-bg); color: var(--error-text); }
    .notice[hidden], .notice.with-icon[hidden] { display: none; }
    .notice.with-icon { display: flex; gap: 8px; align-items: flex-start; }
    .notice.with-icon svg { flex: none; width: 15px; height: 15px; margin-top: 2px; }
    .checks {
      display: grid; gap: 6px; margin: 0; padding: 10px 12px; border-radius: var(--radius-md);
      background: var(--warn-bg); color: var(--warn-text);
      border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
      font-size: 13px; list-style: none;
    }
    .checks[hidden] { display: none; }
    .checks .checks-title { color: inherit; }
    .checks li { display: flex; gap: 8px; align-items: flex-start; }
    .checks li svg { flex: none; width: 15px; height: 15px; margin-top: 2px; }

    .glance {
      display: grid; gap: 6px; padding: 10px 12px; border-radius: var(--radius-md);
      border: 1px solid var(--hairline); background: var(--surface-muted);
      font-size: 13px; color: var(--text); font-variant-numeric: tabular-nums;
    }
    .glance[hidden], .glance-row[hidden] { display: none; }
    .glance-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .glance-row svg { flex: none; width: 15px; height: 15px; color: var(--text-muted); }
    .glance-row .text { min-width: 0; }
    .glance-row.secondary { color: var(--text-secondary); font-size: 12.5px; }
    .relative {
      flex: none; margin-left: auto; padding: 2px 7px; border-radius: var(--radius-sm);
      background: var(--accent-soft); color: var(--on-accent-soft);
      font: 500 10.5px/1.3 var(--font-mono); letter-spacing: 0.04em; text-transform: uppercase;
    }
    .relative.past { background: var(--warn-bg); color: var(--warn-text); }
    .relative[hidden] { display: none; }

    .field { display: grid; gap: 6px; min-width: 0; }
    .label-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .learned { font-size: 11.5px; font-weight: 500; color: var(--accent-strong); }
    .learned[hidden] { display: none; }

    input, textarea, select {
      width: 100%; min-width: 0; min-height: 34px; padding: 6px 10px; margin: 0;
      border: 1px solid var(--field-border); border-radius: var(--radius-md);
      background: var(--surface); color: var(--text);
      font: inherit; font-size: 13.5px; font-variant-numeric: tabular-nums;
      transition: border-color 120ms, box-shadow 120ms;
    }
    select {
      appearance: none;
      padding-inline-end: 38px;
      background-image: linear-gradient(45deg, transparent 50%, var(--text-secondary) 50%),
        linear-gradient(135deg, var(--text-secondary) 50%, transparent 50%);
      background-position: right 18px center, right 13px center;
      background-size: 5px 5px;
      background-repeat: no-repeat;
      text-overflow: ellipsis;
    }
    select:dir(rtl) { background-position: left 13px center, left 18px center; }
    @media (forced-colors: active) {
      select { appearance: auto; background-image: none; padding-inline-end: 12px; }
    }
    input:hover, textarea:hover, select:hover { border-color: var(--text-muted); }
    input:focus, textarea:focus, select:focus {
      outline: none; border-color: var(--focus); box-shadow: 0 0 0 3px var(--focus-halo);
    }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    input[aria-invalid="true"] { border-color: var(--error-text); }
    /* The title reads like a heading: large, tight, with an underline instead of a box. */
    .title-input {
      min-height: 0; padding: 2px 0 7px; border: 0; border-bottom: 1px solid var(--field-border); border-radius: 0;
      background: transparent; font-size: 22px; font-weight: 600; letter-spacing: -0.025em; line-height: 1.25;
    }
    .title-input::placeholder { color: var(--text-muted); }
    .title-input:hover { border-bottom-color: var(--text-muted); }
    .title-input:focus { box-shadow: none; border-bottom: 2px solid var(--focus); padding-bottom: 6px; }
    .title-input[aria-invalid="true"] { border-bottom-color: var(--error-text); }
    textarea { min-height: 80px; resize: vertical; font-size: 13px; line-height: 1.5; }

    .when { display: grid; grid-template-columns: 48px minmax(0, 1fr) 128px; gap: 8px; align-items: center; }
    .when .label { margin: 0; }
    form.all-day .when { grid-template-columns: 48px minmax(0, 1fr); }
    form.all-day .time-input, form.all-day .zone-field { display: none; }
    /* A narrow card (a phone): "Starts" and "Ends" go above their fields, so the whole date shows. */
    @container card-form (max-width: 340px) {
      .when { grid-template-columns: minmax(0, 1fr) minmax(0, 0.8fr); row-gap: 6px; }
      form.all-day .when { grid-template-columns: minmax(0, 1fr); }
      .when .label { grid-column: 1 / -1; }
    }
    .row { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; align-items: center; }
    .row.split { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: end; }
    .row.split:has(.until-field[hidden]) { grid-template-columns: minmax(0, 1fr); }
    .row.split .until-field[hidden] { display: none; }
    .toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; white-space: nowrap; }
    .toggle input { width: 16px; height: 16px; min-height: 0; padding: 0; accent-color: var(--primary); }

    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 4px 10px;
      border: 1px solid var(--hairline-strong); border-radius: 999px; background: var(--surface);
      color: var(--text-secondary); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer;
      transition: background 120ms, border-color 120ms, color 120ms;
    }
    .chip:hover { border-color: var(--field-border); color: var(--text); }
    .chip[aria-checked="true"] { background: var(--accent-softer); border-color: var(--accent); color: var(--on-accent-soft); }
    .dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }

    details summary { cursor: pointer; }
    details[open] summary { margin-bottom: 8px; }

    /* Unsure fields: a soft amber underline, and a button with the text's other dates or times. */
    input.unsure { border-color: color-mix(in srgb, #f29900 70%, var(--field-border)); box-shadow: inset 0 -2px 0 #f29900; }
    .alt-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -6px; }
    .alt-row:not(:has(.alt-button:not([hidden]))) { display: none; }
    .alt-button {
      display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 2px 10px; border-radius: 999px;
      border: 1px dashed color-mix(in srgb, #f29900 60%, transparent); background: color-mix(in srgb, #fbbc04 12%, var(--surface));
      color: var(--warn-text); font: inherit; font-size: 12px; font-weight: 550; cursor: pointer;
    }
    .alt-button[hidden] { display: none; }
    .alt-button:hover { background: color-mix(in srgb, #fbbc04 22%, var(--surface)); }
    .alt-icon { font-size: 13px; transition: transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1); }
    .alt-button:active .alt-icon { transform: rotate(180deg); }

    /* Drag the Starts/Ends labels sideways to change the time (like a slider). */
    .label.scrub {
      position: relative; cursor: ew-resize; user-select: none; touch-action: none; border-radius: var(--radius-sm);
      text-decoration: underline dotted color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 3px;
    }
    .label.scrub:hover, .label.scrub:focus-visible { color: var(--text); }
    .label.scrub:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
    .label.scrub.tick { animation: tick 160ms ease-out; }
    @keyframes tick { 50% { transform: scale(1.12); } }
    .scrub-bubble {
      position: absolute; left: 50%; bottom: calc(100% + 6px); transform: translate(-50%, 4px) scale(0.9); opacity: 0;
      padding: 3px 8px; border-radius: 999px; background: var(--primary); color: var(--on-primary);
      font: 600 12px/1.3 var(--font); letter-spacing: 0; text-transform: none; white-space: nowrap; pointer-events: none;
      transition: opacity 120ms, transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .label.scrub.scrubbing .scrub-bubble { opacity: 1; transform: translate(-50%, 0) scale(1); }

    .calendar-row { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 8px; }
    .calendar-row[hidden], .travel-row[hidden], .reminder-line[hidden] { display: none; }
    .color-field { position: relative; }
    .color-field select { padding-left: 28px; }
    .color-dot { position: absolute; left: 10px; bottom: 11px; width: 12px; height: 12px; border-radius: 50%; border: 1px solid var(--hairline-strong); pointer-events: none; }
    .reminder-line, .travel-note { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-secondary); }
    .reminder-line svg { width: 15px; height: 15px; color: var(--text-muted); flex: none; }
    .travel-row { display: grid; gap: 2px; padding: 9px 12px; border-radius: var(--radius-md); border: 1px solid var(--hairline); background: var(--surface-muted); }
    .travel-note { margin-left: 24px; font-size: 12px; color: var(--text-muted); }

    /* Share sheet: shown in place of the form. */
    .share-sheet { display: grid; grid-auto-rows: max-content; gap: 12px; padding: 18px 16px 16px; overflow-y: auto; animation: field-in 360ms cubic-bezier(0.2, 0.9, 0.3, 1.15); }
    .share-sheet[hidden] { display: none; }
    .share-title { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.02em; line-height: 1.2; }
    .qr-slot { display: grid; place-items: center; padding: 14px; border-radius: var(--radius-lg); background: #ffffff; border: 1px solid var(--hairline-strong); }
    .qr { width: min(220px, 60vw); height: auto; display: block; }
    .share-hint { margin: 0; font-size: 12.5px; color: var(--text-secondary); }
    .share-status { margin: 0; min-height: 18px; font-size: 12.5px; color: var(--good-text); }
    .share-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
    @media (prefers-reduced-motion: reduce) { .share-sheet { animation: none; } }

    /* The tile the card turns into before flying to the calendar. */
    .landing-tile {
      position: absolute; inset: 0; z-index: 2; display: grid; place-content: center; justify-items: center; gap: 2px;
      background: var(--surface); border-radius: inherit; color: var(--text);
    }
    .tile-month { font: 600 13px/1 var(--font-mono); letter-spacing: 0.12em; text-transform: uppercase; color: #ea4335; }
    .tile-day { font: 700 72px/1 var(--font); letter-spacing: -0.04em; }
    .tile-check { display: grid; place-items: center; width: 30px; height: 30px; margin-top: 8px; border-radius: 50%; background: #34a853; color: #fff; font-weight: 700; }

    /* Pinned to the bottom of the card, so Add stays in view however tall the fields above get. */
    footer {
      position: sticky; bottom: 0; z-index: 1;
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      /* No form padding below it, so it sits flush with the card's edge and nothing scrolls past underneath. */
      margin: 2px -16px 0; padding: 12px 16px; border-top: 1px solid var(--hairline);
      background: var(--surface);
    }
    .shortcut { letter-spacing: 0.04em; text-transform: none; }
    .destination {
      flex-basis: 100%; min-width: 0; margin: 0; font-size: 12.5px; line-height: 1.4; color: var(--text-secondary);
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
    }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-left: auto; }
    .button {
      min-height: 34px; padding: 7px 14px; border: 1px solid transparent; border-radius: var(--radius-md);
      font: inherit; font-weight: 550; font-size: 13.5px; cursor: pointer; white-space: nowrap;
      transition: transform 80ms, background 120ms, border-color 120ms, color 120ms;
    }
    .button[hidden] { display: none; }
    .button:active { transform: scale(0.98); }
    .button.secondary { background: transparent; color: var(--text-secondary); }
    .button.secondary:hover { background: var(--surface-muted); color: var(--text); }
    .button.tonal { background: var(--surface); border-color: var(--hairline-strong); color: var(--text); }
    .button.tonal:hover { border-color: var(--field-border); background: var(--surface-muted); }
    .button.primary { background: var(--primary); color: var(--on-primary); }
    .button.primary:hover { background: var(--primary-hover); }
    .button:not(:disabled):hover { border-color: #4285f4; box-shadow: inset 0 1px 0 #ffffff26, 0 3px 10px #20447818; }
    :is(button, input, select, textarea, summary):focus-visible { outline: 3px solid #4285f4; outline-offset: 3px; }
    .card[data-save-state="saved"] { border-color: #34a853; box-shadow: var(--shadow-lg), 0 0 0 3px #34a85326; }
    .card[data-save-state="saved"]::before { background: #34a853; }
    .button.save-complete { background: light-dark(#e6f4ea, #173b26); color: light-dark(#137333, #81c995); border-color: #34a853; opacity: 1; }
    @media (prefers-reduced-motion: reduce) { .button { transition: none; } .button:active { transform: none; } }

    .button:disabled { opacity: 0.6; cursor: progress; }
    .read-report { border-top: 1px solid var(--hairline); padding-top: 12px; }
    .read-report summary { font-weight: 600; cursor: pointer; padding: 8px 0; }
    .read-report textarea { width: 100%; min-height: 80px; resize: vertical; margin: 6px 0 12px; }
    .read-report label { display: block; }
    .read-report .report-consent { display: flex; align-items: flex-start; gap: 8px; margin: 12px 0; }
    .read-report input[type="checkbox"] { width: 18px; height: 18px; flex-shrink: 0; }
    .button.busy { display: inline-flex; align-items: center; gap: 8px; }
    .button.busy::before {
      content: ""; width: 12px; height: 12px; border-radius: 50%;
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent); border-top-color: currentColor;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) {
      form.slide-next, form.slide-previous { animation: none; }
      .button.busy::before { animation: none; }
    }

    .card { border-radius: 24px; background: var(--surface); border-color: light-dark(#c4cbd4, #59616d); box-shadow: none; }
    .card.embedded { width: min(100%, 960px); margin-inline: auto; }
    .card .badge { background: var(--accent-soft); color: var(--accent-strong); }
    .card header { padding: 20px; }
    .card h2 { font: 600 17px/1.35 var(--font); letter-spacing: -0.02em; text-transform: none; color: var(--text); }
    .card h2::before { display: none; }
    .card .label, .card .checks-title, .card details summary { font: 650 14px/1.4 var(--font); letter-spacing: 0; text-transform: none; }
    .card input:not([type="checkbox"]), .card select { min-height: 42px; border-radius: 12px; }
    .card .title-input {
      min-height: 52px; padding: 10px 14px; border: 1px solid var(--field-border); border-radius: 12px;
      box-shadow: none; background: var(--surface-muted); font-size: 23px; font-weight: 650;
    }
    .card .title-input:hover { border-color: var(--text-secondary); }
    .card .title-input:focus { border-color: #4285f4; box-shadow: none; padding: 10px 14px; }
    .card .title-input:focus-visible { outline: 2px solid #4285f4; outline-offset: 3px; }
    .card .title-input[aria-invalid="true"] { border-color: var(--error-text); }
    .card .badge { background: transparent; width: 34px; height: 34px; }
    .card .badge svg { width: 32px; height: 32px; display: block; }
    .title-editor { position: relative; }
    .title-editor .title-input { padding-inline-end: 44px; }
    .title-editor .title-input:focus { padding-inline-end: 44px; }
    .title-editor > svg { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); width: 17px; height: 17px; color: var(--text-secondary); pointer-events: none; }
    .card form { padding: 20px 24px 0; gap: 18px; }
    .card footer { margin-inline: -24px; padding: 16px 24px; }
    .card .destination { background: var(--surface-muted); border: 1px solid var(--hairline); }
    @media (max-width: 480px) {
      .card form { padding-inline: 16px; }
      .card footer { margin-inline: -16px; padding-inline: 16px; }
    }
    .card input, .card select, .card textarea, .card .button { font-size: 15px; }
    .card textarea { min-height: 110px; }
    .card .button { min-height: 42px; border-radius: 999px; padding: 10px 18px; }
    .card .button.primary { background: #1a73e8; color: #fff; }
    .card .button.primary:hover { background: #1765cc; }
    .card .chip { min-height: 36px; border-radius: 999px; }
    .card .chip[aria-checked="true"] { background: var(--accent-soft); color: var(--accent-strong); border-color: #4285f4; }
    .card .destination { display: block; overflow: visible; padding: 10px 12px; background: var(--surface-muted); border-radius: 12px; }
    .card input[hidden], .card .field[hidden], .card .chips[hidden] { display: none; }
`;

  const ICON_ATTRIBUTES =
    'width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const PREVIEW_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/></svg>`;
  const HIGHLIGHT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>`;
  const TEXT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M4 7V5h16v2M9 19h6M12 5v14"/></svg>`;
  // Exact bundled logo, inlined so host-page image policies cannot hide it.
  const BRAND_LOGO =
    '<svg width="1643" height="1716" viewBox="0 0 1643 1716" fill="none" xmlns="http://www.w3.org/2000/svg">\n<rect x="123" y="179" width="1398" height="1398" fill="white"/>\n<mask id="stroke0_229_130">\n<path d="M410.98 80L410.001 319M1232 80V319M485.648 890.668C511.863 904.647 547.715 917.636 595.578 926.036M595.578 926.036C629.792 932.04 670.144 935.699 717.5 935.699C831.105 935.699 967.827 873.506 1016.78 783.607C1065.74 693.709 1081.44 597.272 994.614 538.429C943.81 508.694 817.261 497.566 717.5 636.5C667.966 705.484 618.653 814.638 595.578 926.036ZM595.578 926.036C572.18 1038.99 575.76 1154.25 633.442 1232.28C745.211 1383.48 988.148 1216.75 988.148 1216.75M380.545 1636H1262.46C1367.66 1636 1420.26 1636 1460.44 1615.53C1495.78 1597.52 1524.52 1568.78 1542.53 1533.44C1563 1493.26 1563 1440.66 1563 1335.46V453.545C1563 348.344 1563 295.744 1542.53 255.563C1524.52 220.218 1495.78 191.482 1460.44 173.473C1420.26 153 1367.66 153 1262.46 153H380.545C275.344 153 222.744 153 182.563 173.473C147.218 191.482 118.482 220.218 100.473 255.563C80 295.744 80 348.344 80 453.545V1335.46C80 1440.66 80 1493.26 100.473 1533.44C118.482 1568.78 147.218 1597.52 182.563 1615.53C222.744 1636 275.344 1636 380.545 1636Z" stroke-width="160" stroke-linecap="round" stroke="white"/>\n</mask>\n<g clip-path="url(#paint0_angular_229_130_clip_path)" data-figma-skip-parse="true" mask="url(#stroke0_229_130)"><g transform="matrix(0.523 -0.539 0.663386 0.643694 1040 1040.5)"><foreignObject x="-2814.81" y="-2814.81" width="5629.62" height="5629.62"><div xmlns="http://www.w3.org/1999/xhtml" style="background:conic-gradient(from 90deg,rgba(191, 104, 205, 1) 0deg,rgba(191, 105, 209, 1) 1.24224deg,rgba(0, 142, 253, 1) 51.9231deg,rgba(0, 142, 253, 1) 149.975deg,rgba(0, 165, 171, 1) 171.335deg,rgba(0, 188, 90, 1) 189.608deg,rgba(255, 206, 85, 1) 227.992deg,rgba(220, 75, 69, 1) 312.667deg,rgba(191, 104, 205, 1) 360deg);height:100%;width:100%;opacity:1"></div></foreignObject></g></g><path d="M410.98 80L410.001 319M1232 80V319M485.648 890.668C511.863 904.647 547.715 917.636 595.578 926.036M595.578 926.036C629.792 932.04 670.144 935.699 717.5 935.699C831.105 935.699 967.827 873.506 1016.78 783.607C1065.74 693.709 1081.44 597.272 994.614 538.429C943.81 508.694 817.261 497.566 717.5 636.5C667.966 705.484 618.653 814.638 595.578 926.036ZM595.578 926.036C572.18 1038.99 575.76 1154.25 633.442 1232.28C745.211 1383.48 988.148 1216.75 988.148 1216.75M380.545 1636H1262.46C1367.66 1636 1420.26 1636 1460.44 1615.53C1495.78 1597.52 1524.52 1568.78 1542.53 1533.44C1563 1493.26 1563 1440.66 1563 1335.46V453.545C1563 348.344 1563 295.744 1542.53 255.563C1524.52 220.218 1495.78 191.482 1460.44 173.473C1420.26 153 1367.66 153 1262.46 153H380.545C275.344 153 222.744 153 182.563 173.473C147.218 191.482 118.482 220.218 100.473 255.563C80 295.744 80 348.344 80 453.545V1335.46C80 1440.66 80 1493.26 100.473 1533.44C118.482 1568.78 147.218 1597.52 182.563 1615.53C222.744 1636 275.344 1636 380.545 1636Z" stroke-width="160" stroke-linecap="round" stroke="black" stroke-opacity="0" data-figma-gradient-stroke="{&#34;type&#34;:&#34;GRADIENT_ANGULAR&#34;,&#34;stops&#34;:[{&#34;color&#34;:{&#34;r&#34;:0.74901962280273438,&#34;g&#34;:0.41176471114158630,&#34;b&#34;:0.81960785388946533,&#34;a&#34;:1.0},&#34;position&#34;:0.0034506595693528652},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.55686277151107788,&#34;b&#34;:0.99215686321258545,&#34;a&#34;:1.0},&#34;position&#34;:0.14423076808452606},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.55686277151107788,&#34;b&#34;:0.99215686321258545,&#34;a&#34;:1.0},&#34;position&#34;:0.41659587621688843},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.64705884456634521,&#34;b&#34;:0.67254900932312012,&#34;a&#34;:1.0},&#34;position&#34;:0.47593045234680176},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.73725491762161255,&#34;b&#34;:0.35294118523597717,&#34;a&#34;:1.0},&#34;position&#34;:0.52668941020965576},{&#34;color&#34;:{&#34;r&#34;:1.0,&#34;g&#34;:0.80878072977066040,&#34;b&#34;:0.33614408969879150,&#34;a&#34;:1.0},&#34;position&#34;:0.63330972194671631},{&#34;color&#34;:{&#34;r&#34;:0.86274510622024536,&#34;g&#34;:0.29411765933036804,&#34;b&#34;:0.27058824896812439,&#34;a&#34;:1.0},&#34;position&#34;:0.86851978302001953}],&#34;transform&#34;:{&#34;m00&#34;:1045.9997558593750,&#34;m01&#34;:1326.7727050781250,&#34;m02&#34;:-146.38616943359375,&#34;m10&#34;:-1077.9998779296875,&#34;m11&#34;:1287.3878173828125,&#34;m12&#34;:935.8059082031250},&#34;opacity&#34;:1.0,&#34;blendMode&#34;:&#34;NORMAL&#34;,&#34;stopsVar&#34;:[{&#34;color&#34;:{&#34;r&#34;:0.74901962280273438,&#34;g&#34;:0.41176471114158630,&#34;b&#34;:0.81960785388946533,&#34;a&#34;:1.0},&#34;position&#34;:0.0034506595693528652},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.55686277151107788,&#34;b&#34;:0.99215686321258545,&#34;a&#34;:1.0},&#34;position&#34;:0.14423076808452606},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.55686277151107788,&#34;b&#34;:0.99215686321258545,&#34;a&#34;:1.0},&#34;position&#34;:0.41659587621688843},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.64705884456634521,&#34;b&#34;:0.67254900932312012,&#34;a&#34;:1.0},&#34;position&#34;:0.47593045234680176},{&#34;color&#34;:{&#34;r&#34;:0.0,&#34;g&#34;:0.73725491762161255,&#34;b&#34;:0.35294118523597717,&#34;a&#34;:1.0},&#34;position&#34;:0.52668941020965576},{&#34;color&#34;:{&#34;r&#34;:1.0,&#34;g&#34;:0.80878072977066040,&#34;b&#34;:0.33614408969879150,&#34;a&#34;:1.0},&#34;position&#34;:0.63330972194671631},{&#34;color&#34;:{&#34;r&#34;:0.86274510622024536,&#34;g&#34;:0.29411765933036804,&#34;b&#34;:0.27058824896812439,&#34;a&#34;:1.0},&#34;position&#34;:0.86851978302001953}],&#34;visible&#34;:true}"/>\n<defs>\n<clipPath id="paint0_angular_229_130_clip_path"><rect x="-640" y="-640" width="2923" height="2996"/></clipPath></defs>\n</svg>\n';
  const CLOSE_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M18 6 6 18M6 6l12 12"/></svg>`;
  const PREVIOUS_ICON = `<svg ${ICON_ATTRIBUTES}><path d="m15 18-6-6 6-6"/></svg>`;
  const NEXT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="m9 18 6-6-6-6"/></svg>`;
  const CLOCK_ICON = `<svg ${ICON_ATTRIBUTES}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
  const GLOBE_ICON = `<svg ${ICON_ATTRIBUTES}><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`;
  const REPEAT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>`;
  const ALERT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>`;
  const BELL_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`;
  const BOLT_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>`;
  const SPARKLE_ICON = `<svg ${ICON_ATTRIBUTES}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/></svg>`;

  const SOURCE_LABELS = {
    screenshot: "Screenshot",
    highlight: "Highlighted text",
    image: "Image",
    text: "Pasted text",
  };
  const isMac = /mac|iphone|ipad/i.test(/** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform);

  /**
   * Category picker: a radio group of chips with arrow-key support.
   * @param {string} selectedId
   * @param {(id: string) => void} [onChange] called when the user picks a category
   */
  function createCategoryPicker(selectedId, onChange = () => {}) {
    let value = categories.DEFAULT_CATEGORY_ID;
    const group = el("div", { className: "chips", role: "radiogroup", "aria-label": "Category" });

    // Keep historical categories readable in saved records, but remove them from new choices.
    const choices = categories.CATEGORIES.filter((item) => !["fitness", "before-lunch"].includes(item.id));
    const custom = el("input", {
      type: "text",
      maxLength: 40,
      placeholder: "Name your category",
      "aria-label": "Custom category name",
      hidden: true,
    });
    const chips = choices.map((category) =>
      el("button", { type: "button", className: "chip", role: "radio" }, [
        el("span", { className: "dot", style: { background: `var(--cat-${category.id})` } }),
        category.label,
      ])
    );

    function select(index, { focus = false } = {}) {
      value = choices[index].id;
      custom.hidden = value !== "other";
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
      const isCustom = valid.startsWith("custom:");
      select(
        Math.max(
          0,
          choices.findIndex(
            (category) => category.id === (isCustom || ["fitness", "before-lunch"].includes(valid) ? "other" : valid)
          )
        )
      );
      custom.value = isCustom ? valid.slice(7) : "";
      if (isCustom) value = valid;
    }

    chips.forEach((chip, index) => {
      chip.addEventListener("click", () => {
        select(index);
        onChange(value);
      });
      chip.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        select((index + step + chips.length) % chips.length, { focus: true });
        onChange(value);
      });
    });

    custom.addEventListener("input", () => {
      value = custom.value.trim() ? `custom:${custom.value.trim().replace(/[<>\r\n]/g, "")}` : "other";
      onChange(value);
    });
    group.append(...chips);
    const wrapper = el("div", { className: "field" }, [group, custom]);
    setValue(selectedId);
    return { element: wrapper, getValue: () => value, setValue };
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
    const interval = el("input", { type: "number", min: 1, max: 99, value: "1", "aria-label": "Repeat every" });
    const frequency = el("select", { "aria-label": "Repeat unit" }, [
      ...[
        ["DAILY", "Days"],
        ["WEEKLY", "Weeks"],
        ["MONTHLY", "Months"],
        ["YEARLY", "Years"],
      ].map(([value, label]) => el("option", { value }, [label])),
    ]);
    const days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].map((code, index) => ({
      code,
      control: el("input", {
        type: "checkbox",
        "aria-label": ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][index],
      }),
    }));
    const weekdays = el(
      "div",
      { className: "chips" },
      days.map(({ code, control }) => el("label", { className: "toggle" }, [control, code]))
    );
    const custom = el("div", { className: "field", hidden: true }, [
      el("label", { className: "field" }, [el("span", { className: "label" }, ["Repeat every"]), interval]),
      frequency,
      weekdays,
      el("p", { className: "share-hint" }, [
        "Choose an interval and unit. For weekly repeats, select days; leave them clear to use the event’s weekday. Monthly repeats use the event’s day of the month.",
      ]),
    ]);
    const syncCustom = () => {
      custom.hidden = select.value !== "custom";
      weekdays.hidden = frequency.value !== "WEEKLY";
    };
    select.addEventListener("change", syncCustom);
    frequency.addEventListener("change", syncCustom);

    function render(chosenIndex) {
      select.replaceChildren(...options.map((option, index) => el("option", { value: String(index) }, [option.label])));
      select.append(el("option", { value: "custom" }, ["Custom…"]));
      select.value = String(Math.max(0, chosenIndex));
      syncCustom();
    }

    /**
     * @param {RepeatRule|null} rule
     * @param {string} startIso
     */
    function setValue(rule, startIso) {
      options = recurrence.recurrenceOptions(startIso, rule);
      render(options.findIndex((option) => recurrence.samePattern(option.rule, rule, startIso)));
      until.value = rule?.until ?? "";
      interval.value = String(rule?.interval || 1);
      frequency.value = rule?.freq || "WEEKLY";
      for (const { code, control } of days) control.checked = Boolean(rule?.byDay?.includes(code));
    }

    /** Keeps the same kind of repeat when the start date moves. */
    function followStartDate(startIso) {
      if (select.value === "custom") return;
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

    const getPattern = () =>
      select.value === "custom"
        ? {
            freq: /** @type {RepeatRule["freq"]} */ (frequency.value),
            interval: Math.max(1, Math.min(99, Math.floor(Number(interval.value) || 1))),
            byDay:
              frequency.value === "WEEKLY" ? days.filter(({ control }) => control.checked).map(({ code }) => code) : [],
            until: "",
          }
        : (options[Number(select.value)]?.rule ?? null);

    /** @returns {RepeatRule|null} */
    function getValue() {
      const pattern = getPattern();
      return pattern ? { ...pattern, until: until.value } : null;
    }

    return { select, until, custom, setValue, followStartDate, getValue };
  }

  /**
   * Opens the card pre-filled with one or more drafts.
   *
   * @param {Array<EventDraft>} drafts at least one
   * @param {Object} options
   * @param {"screenshot"|"highlight"} options.source
   * @param {boolean} options.foundText whether any text was captured
   * @param {{ mimeType: string, data: string }} [options.capturedMedia] selected Gemini source media
   * @param {string} [options.capturedText] original text, held only in memory for opt-in reports
   * @param {boolean} [options.readFromImage] whether the text came from OCR
   * @param {string|null} [options.imageDataUrl] cropped screenshot to preview
   * @param {EventDraft|null} [options.combinedDraft]
   *   all the text read as one event, offered when several events were found
   * @param {"system"|"light"|"dark"} [options.theme]
   * @param {(event: { title: string, date: string, calendarId?: string }) => Promise<{ addedOn: string } | null>} [options.findEarlierCopy]
   *   looks up whether the same event was added before
   * @param {HTMLElement|null} [options.container] show the card inside this element instead of floating over the page
   * @param {{ preferences: any, connected: boolean, email?: string, locale?: any, calendars: Array<{ id: string, name: string, color: string, primary: boolean }> } | null} [options.calendar]
   *   how events are added (from calendarActions.calendarStatus); one-click add shows the calendar, color, and reminders
   * @param {(event: object, calendarId: string) => Promise<string>} [options.findConflicts] "You have … then", or ""
   * @param {(events: object[], options: { calendarId?: string, colorId?: string }) => Promise<unknown>} options.onSubmit
   * @param {string|null} [options.recoveryId] recovered draft identity
   *   Throw to keep the card open and show the message.
   * @param {(() => Promise<void>)|null} [options.onRetry]
   * @returns {Promise<void>} resolves when the card closes
   */
  function openEventPanel(
    drafts,
    {
      source,
      foundText,
      capturedText = "",
      readFromImage = false,
      imageDataUrl = null,
      combinedDraft = null,
      theme = "system",
      findEarlierCopy = async () => null,
      container = null,
      calendar = null,
      findConflicts = async () => "",
      onSubmit,
      onRetry = null,
      recoveryId = null,
    }
  ) {
    closeActive?.();
    document.getElementById(HOST_ID)?.remove(); // one left behind by an older version of the extension

    const opener = /** @type {HTMLElement|null} */ (document.activeElement);
    return new Promise((resolve) => {
      /** @type {Array<EventDraft & { added: boolean }>} */
      let events = drafts.map(calendarUrl.withDefaultEnd).map((draft) => ({
        ...draft,
        checks: (draft.checks || []).filter((check) => !/^AI suggestion:/i.test(check.message || "")),
        added: false,
      }));
      let index = 0;
      const draftId = recoveryId || crypto.randomUUID();
      let draftQueue = Promise.resolve();
      let draftTimer = 0;
      let submitting = false;
      let recoveryRequired = false;
      let closed = false;
      let closing = false;

      const host = global.SnapCal.dom.uiHost(HOST_ID);
      const root = host.attachShadow({ mode: "closed" });
      // Over a web page, keep typing inside the card. Chat sites like Discord listen for keys on the page and
      // move focus to their own message box when the key didn't come from one of their inputs.
      if (!container) global.SnapCal.dom.keepKeysInside(host);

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
      const learnedHint = el("span", { className: "learned", hidden: true }, ["Learned from your choices"]);
      const categoryPicker = createCategoryPicker(categories.DEFAULT_CATEGORY_ID, () => {
        learnedHint.hidden = true;
      });

      const oneClick = Boolean(calendar?.connected);
      const travelMinutes = calendar?.preferences?.travel?.minutes ?? 15;
      const travelAutoOn = Boolean(calendar?.preferences?.travel?.autoOn);

      // One-click add: which calendar, which color, and the category's reminders.
      const calendarSelect = el("select", { "aria-label": "Calendar" });
      for (const entry of calendar?.calendars ?? []) {
        calendarSelect.append(el("option", { value: entry.primary ? "primary" : entry.id }, [entry.name]));
      }
      if (!calendarSelect.options.length) calendarSelect.append(el("option", { value: "primary" }, ["Your calendar"]));
      calendarSelect.value = calendar?.preferences?.calendarId ?? "primary";
      if (!calendarSelect.value) calendarSelect.value = "primary";
      const colorSelect = el("select", { "aria-label": "Event color" }, [
        el("option", { value: "" }, ["Calendar color"]),
        ...(googleCalendar?.EVENT_COLORS ?? []).map((color) => el("option", { value: color.id }, [color.name])),
      ]);
      colorSelect.value = calendar?.preferences?.colorId ?? "";
      const colorDot = el("span", { className: "color-dot" });
      const syncColorDot = () => {
        const chosen = googleCalendar?.EVENT_COLORS.find((color) => color.id === colorSelect.value);
        const calendarColor = calendar?.calendars?.find(
          (entry) => (entry.primary ? "primary" : entry.id) === calendarSelect.value
        )?.color;
        colorDot.style.background = chosen?.hex ?? calendarColor ?? "#039be5";
      };
      const calendarRow = el("div", { className: "calendar-row", hidden: !oneClick }, [
        el("label", { className: "field" }, [el("span", { className: "label" }, ["Calendar"]), calendarSelect]),
        el("label", { className: "field color-field" }, [
          el("span", { className: "label" }, ["Color"]),
          colorSelect,
          colorDot,
        ]),
      ]);
      // One short line beside the button about what it does (the title leads the card, not this).
      const destination = el("p", { className: "destination", role: "status" }, [
        oneClick
          ? `Save to ${calendar?.email || "your connected Google account"}. Calendar: ${calendarSelect.selectedOptions[0]?.textContent || "Primary"}.`
          : calendar?.email
            ? `Opening for ${calendar.email}. Before saving, check Calendar’s profile icon and switch to this account if needed.`
            : "No account selected. Check Calendar’s profile icon and choose the account you want before saving.",
      ]);
      calendarSelect.addEventListener("change", () => {
        destination.textContent = `Save to ${calendar?.email || "your connected Google account"}. Calendar: ${calendarSelect.selectedOptions[0]?.textContent || "Primary"}.`;
        updateDuplicate();
      });
      const reminderText = el("span", {});
      const reminderLine = el("p", { className: "reminder-line", hidden: !oneClick || !reminders }, [
        svgIcon(BELL_ICON),
        reminderText,
      ]);

      // Travel time before events at an address.
      const travelToggle = el("input", { type: "checkbox" });
      const travelRow = el("div", { className: "travel-row", hidden: true }, [
        el("label", { className: "toggle" }, [travelToggle, `Leave ${travelMinutes} min early`]),
        el("span", { className: "travel-note" }, ["Adds a travel block before the event"]),
      ]);

      const conflictNotice = el("p", { className: "notice warn", role: "status", hidden: true });
      const alternativeList = el("div", {
        className: "actions",
        role: "group",
        "aria-label": "Alternative free times",
      });
      const alternativeButton = el("button", { type: "button", className: "text-button", hidden: !oneClick }, [
        "Find another free time",
      ]);
      alternativeButton.addEventListener("click", async () => {
        alternativeButton.disabled = true;
        try {
          const current = readEvent();
          const response = await chrome.runtime.sendMessage({
            type: "CALENDAR_ALTERNATIVES",
            event: { ...events[index], ...current },
            calendarId: calendarSelect.value,
          });
          if (!response?.ok) throw new Error(response?.error || "Couldn't check availability.");
          alternativeList.replaceChildren(
            ...response.alternatives.map((slot) => {
              const choice = el("button", { type: "button", className: "button ghost" }, [
                `${slot.startTime}–${slot.endTime}`,
              ]);
              choice.addEventListener("click", () => {
                Object.assign(events[index], current, slot);
                fill(events[index]);
                persistDraft();
                alternativeList.replaceChildren();
              });
              return choice;
            })
          );
          conflictNotice.hidden = false;
          conflictNotice.textContent = response.alternatives.length
            ? "Free when checked in the destination and primary calendars. Availability can change."
            : "No alternative found in the next 8 hours on this date.";
        } catch (error) {
          showError(error.message);
        } finally {
          alternativeButton.disabled = false;
        }
      });
      const errorNotice = el("p", { className: "notice error", role: "alert", hidden: true });
      const statusNotice = el("p", { className: "notice good", role: "status", hidden: true });
      const duplicateNotice = el("p", { className: "notice warn", role: "status", hidden: true });
      const checksList = el("ul", {
        id: "snapcal-validation",
        className: "checks",
        role: "status",
        "aria-label": "Check before adding",
        hidden: true,
      });
      for (const field of Object.values(fields)) field.setAttribute("aria-describedby", "snapcal-validation");
      const recoveryNote = el("p", { className: "notice info", role: "status" });
      // A button, not a link: on a website, Chrome blocks links to the extension's own pages
      // (ERR_BLOCKED_BY_CLIENT), so the background opens the page instead.
      const savedWork = el("button", { type: "button", className: "text-button" }, ["Drafts & History"]);
      savedWork.addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "OPEN_SAVED_WORK" }).catch(() => {});
      });
      const discard = el("button", { type: "button", className: "text-button" }, ["Delete this draft"]);
      discard.addEventListener("click", async () => {
        clearTimeout(draftTimer);
        await draftQueue;
        await global.SnapCal.calendarActions?.completeDraft(draftId);
        closed = true;
        close();
      });

      const glanceText = (className) => el("span", { className });
      const glance = {
        when: glanceText("text"),
        relative: el("span", { className: "relative" }),
        local: glanceText("text"),
        repeat: glanceText("text"),
      };
      const localRow = el("div", { className: "glance-row secondary" }, [svgIcon(GLOBE_ICON), glance.local]);
      const repeatRow = el("div", { className: "glance-row secondary" }, [svgIcon(REPEAT_ICON), glance.repeat]);
      const glancePanel = el("div", { className: "glance", "aria-live": "polite" }, [
        el("div", { className: "glance-row" }, [svgIcon(CLOCK_ICON), glance.when, glance.relative]),
        localRow,
        repeatRow,
      ]);
      const badges = el("div", { className: "badges" });
      const submitButton = el("button", { className: "button primary", type: "submit" }, ["Add to Calendar"]);
      const addAllButton = el("button", { className: "button tonal", type: "button" });
      const cancelButton = el("button", { className: "button secondary", type: "button" }, ["Cancel"]);
      const exportButton = el("button", { className: "button secondary", type: "button" }, ["Export .ics"]);
      // With Google Calendar connected, Add saves straight away; this opens a filled-in Calendar tab instead.
      const openInsteadButton = el("button", { className: "button secondary", type: "button", hidden: !oneClick }, [
        "Edit in Google Calendar",
      ]);
      const shareButton = el("button", { className: "button secondary", type: "button" }, ["Share"]);
      const reportText = el("textarea", { "aria-label": "Text to include in the report", maxlength: "2000" });
      const reportCorrection = el("textarea", { "aria-label": "What should the event say?", maxlength: "1000" });
      const reportConsent = el("input", { type: "checkbox" });
      const reportOpen = el("button", { className: "button tonal", type: "button", disabled: true }, [
        "Open GitHub report",
      ]);
      const reportStatus = el("p", { role: "status" });
      const reportDetails = el("details", { className: "read-report" }, [
        el("summary", {}, ["Report a wrong read"]),
        el("p", {}, [
          "Reports are public on GitHub. Remove personal information. Nothing is shared until you choose to open a report; submit it on GitHub to send it.",
        ]),
        el("label", {}, ["Text to include (optional)", reportText]),
        el("label", {}, ["What should the event say?", reportCorrection]),
        el("label", { className: "report-consent" }, [
          reportConsent,
          "I agree to share these details in a public GitHub report.",
        ]),
        reportOpen,
        reportStatus,
      ]);
      let reportInitialized = false;
      reportDetails.addEventListener("toggle", () => {
        if (reportDetails.open && !reportInitialized) {
          reportText.value = capturedText.slice(0, 2000);
          reportInitialized = true;
        }
      });
      const updateReport = () => {
        reportOpen.disabled = !reportConsent.checked || !reportCorrection.value.trim();
      };
      reportConsent.addEventListener("change", updateReport);
      reportCorrection.addEventListener("input", updateReport);
      reportOpen.addEventListener("click", () => {
        if (!reportConsent.checked || !reportCorrection.value.trim()) return;
        const url = new URL("https://github.com/angelacchan1/gcal-add-event-extension/issues/new");
        url.searchParams.set("title", "Wrong event read");
        url.searchParams.set(
          "body",
          `Capture method: ${source}\n\nText supplied:\n${reportText.value.slice(0, 2000)}\n\nExpected result:\n${reportCorrection.value.slice(0, 1000)}`
        );
        if (url.href.length > 8000) {
          reportStatus.textContent = "This report is too long for a link. Shorten the text before opening it.";
          return;
        }
        const opened = window.open(url.href, "_blank");
        if (opened) opened.opener = null;
        reportStatus.textContent = opened
          ? "Review and submit your report on GitHub."
          : "Your browser blocked the report window. Allow popups and try again.";
      });
      const retryButton = el("button", { className: "text-button", type: "button", hidden: !onRetry }, [
        "Retry capture",
      ]);
      retryButton.addEventListener("click", () => {
        close();
        onRetry?.().catch(console.error);
      });
      openInsteadButton.addEventListener("click", () => addCurrent({ openInstead: true }));
      exportButton.addEventListener("click", () => {
        try {
          const event = { ...events[index], ...readEvent() };
          const block = event.travelMinutes > 0 ? travel?.travelEvent(event, event.travelMinutes) : null;
          const withReminders = (item) => ({ ...item, reminders: currentReminders(item.category) });
          global.SnapCal.calendarExport.download([
            withReminders(event),
            ...(block ? [{ ...block, reminders: [0] }] : []),
          ]);
        } catch (error) {
          showError(error.message);
        }
      });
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
      // Text was read, but nothing in it resembles an event or a plan.
      const noEventFound = foundText && !drafts.some(eventParser.looksLikeEvent);
      const noEventMessage = `No event found. The ${
        source === "highlight" ? "highlighted text" : "text"
      } doesn't look like an event. Fill in the details below, or try capturing the event again.`;

      const field = (label, control, className = "field") =>
        el("label", { className }, [el("span", { className: "label" }, [label]), control]);
      const untilField = field("Until (optional)", repeat.until, "field until-field");
      const zoneField = el("div", { className: "field zone-field" }, [timeZone.element]);
      const notesDetails = field("Notes", fields.details);

      const startsLabel = el("span", { className: "label" }, ["Starts"]);
      const endsLabel = el("span", { className: "label" }, ["Ends"]);
      cardWidgets.makeTimeScrubber(startsLabel, fields.startTime, "start time");
      cardWidgets.makeTimeScrubber(endsLabel, fields.endTime, "end time");
      const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
      const dateChoice = cardWidgets.createAlternativeButton(
        (value) => dayFormat.format(dateParser.parseIsoDate(value)),
        (value) => {
          fields.date.value = value;
          fields.date.dispatchEvent(new Event("change", { bubbles: true }));
          fields.date.classList.remove("unsure");
        }
      );
      const timeChoice = cardWidgets.createAlternativeButton(cardWidgets.clockLabel, (value) => {
        fields.startTime.value = value;
        fields.startTime.dispatchEvent(new Event("change", { bubbles: true }));
        fields.startTime.classList.remove("unsure");
      });

      const noEventNotice = noEventFound
        ? el("p", { className: "notice error with-icon", role: "alert" }, [
            svgIcon(ALERT_ICON),
            el("span", {}, [noEventMessage]),
          ])
        : null;
      const form = el("form", { noValidate: true }, [
        foundText ? null : el("p", { className: "notice warn" }, [missingTextMessage]),
        noEventNotice,
        readFromImage
          ? el("p", { className: "notice info" }, ["Read from the image. Double-check the details."])
          : null,
        statusNotice,
        errorNotice,
        checksList,
        duplicateNotice,
        conflictNotice,
        alternativeList,
        field(
          "Title",
          el("div", { className: "title-editor" }, [
            fields.title,
            svgIcon(
              `<svg ${ICON_ATTRIBUTES} aria-hidden="true"><path d="m16 3 5 5-12 12H4v-5Z"/><path d="m14 5 5 5"/></svg>`
            ),
          ])
        ),
        glancePanel,
        el("div", { className: "when" }, [
          startsLabel,
          fields.date,
          fields.startTime,
          endsLabel,
          fields.endDate,
          fields.endTime,
        ]),
        el("div", { className: "alt-row" }, [dateChoice.element, timeChoice.element]),
        el("div", { className: "row" }, [el("label", { className: "toggle" }, [fields.allDay, "All day"]), zoneField]),
        el("div", { className: "row split" }, [field("Repeats", repeat.select), untilField]),
        repeat.custom,
        field("Location", fields.location),
        travelRow,
        el("div", { className: "field" }, [
          el("div", { className: "label-row" }, [el("span", { className: "label" }, ["Category"]), learnedHint]),
          categoryPicker.element,
        ]),
        calendarRow,
        reminderLine,
        notesDetails,
        reportDetails,
        recoveryNote,
        el("details", {}, [
          el("summary", {}, ["More actions"]),
          alternativeButton,
          shareButton,
          exportButton,
          retryButton,
          discard,
          savedWork,
        ]),
        el("footer", {}, [
          destination,
          el("span", { className: "shortcut" }, [isMac ? "⌘ Enter to add" : "Ctrl+Enter to add"]),
          el("div", { className: "actions" }, [cancelButton, openInsteadButton, addAllButton, submitButton]),
        ]),
      ]);
      // Each part of the form gets its place in the opening animation.
      [...form.children].forEach((child, position) =>
        /** @type {HTMLElement} */ (child).style.setProperty("--i", String(position))
      );
      const sharePanel = cardWidgets.createSharePanel({
        onClose: () => {
          sharePanel.close();
          form.hidden = false;
          shareButton.focus({ preventScroll: true });
        },
      });

      const header = el("header", {}, [
        el("div", { className: "header-row" }, [
          el("span", { className: "badge", "aria-hidden": "true" }, [svgIcon(BRAND_LOGO)]),
          el("div", { className: "heading" }, [
            el("h2", { id: "snapcal-heading" }, ["Add to Google Calendar"]),
            badges,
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
          className: container ? "card embedded entering" : "card entering",
          role: "dialog",
          "aria-labelledby": "snapcal-heading",
          "data-theme": theme === "system" ? undefined : theme,
        },
        [header, form, sharePanel.element]
      );
      setTimeout(() => card.classList.remove("entering"), ENTRANCE_MS);
      shareButton.addEventListener("click", () => {
        form.hidden = true;
        sharePanel.open({ ...forCalendar(events[index]), ...readEvent() });
        global.SnapCal.calendarActions?.reportFeature?.("share");
      });

      root.addEventListener("change", (event) => {
        const field = event.target;
        if (!event.isTrusted || !(field instanceof HTMLElement)) return;
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        field.animate([{ backgroundColor: "rgba(66,133,244,.16)" }, { backgroundColor: "transparent" }], {
          duration: 650,
        });
      });
      root.append(el("style", { textContent: STYLES }), card);
      (container ?? document.documentElement).append(host);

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

      // ---------- At-a-glance summary, badges, and warnings ----------

      function updateGlance() {
        const summary = eventSummary.summarizeEvent(readEvent(), { clock: calendar?.locale?.clock || "auto" });
        glancePanel.hidden = !summary.when;
        glance.when.textContent = summary.when;
        glance.relative.textContent = summary.isPast ? "In the past" : summary.relative;
        glance.relative.hidden = !summary.relative && !summary.isPast;
        glance.relative.classList.toggle("past", summary.isPast);
        glance.local.textContent = summary.local;
        localRow.hidden = !summary.local;
        glance.repeat.textContent = summary.repeat;
        repeatRow.hidden = !summary.repeat;
      }

      /** @param {string} isoDay YYYY-MM-DD → "today", "yesterday", "3 days ago" */
      function daysAgo(isoDay) {
        const added = dateParser.parseIsoDate(isoDay);
        const today = new Date();
        const days = Math.round(
          (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - added.getTime()) / MS_PER_DAY
        );
        return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(-days, "day");
      }

      // Duplicate checks ask the background, so they're debounced and only the latest answer counts.
      let duplicateTimer = 0;
      let duplicateRequest = 0;
      function updateDuplicate() {
        const requestId = ++duplicateRequest;
        clearTimeout(duplicateTimer);
        duplicateNotice.hidden = true;
        duplicateNotice.textContent = "";
        duplicateTimer = window.setTimeout(async () => {
          const earlier = await findEarlierCopy({
            title: fields.title.value.trim(),
            date: fields.date.value,
            calendarId: calendarSelect.value,
          });
          if (requestId !== duplicateRequest) return;
          duplicateNotice.hidden = !earlier;
          if (earlier) {
            duplicateNotice.textContent =
              earlier.addedOn === "calendar"
                ? "An event with this name already exists in the destination Calendar on this date. Check it before creating another copy."
                : `You already added this event ${daysAgo(earlier.addedOn)}. Adding it again makes a second copy.`;
          }
        }, DUPLICATE_CHECK_DELAY_MS);
      }

      // ---------- Checks before adding (never blocking) ----------

      let editedFields = new Set();

      /** What isn't right yet: the link builder's warnings plus the parser's guesses the user hasn't touched. */
      function currentWarnings(event = { ...events[index], ...readEvent() }) {
        const guesses = (events[index]?.checks ?? []).filter(
          (check) => !(FIELDS_BY_CHECK[check.field] ?? [check.field]).some((field) => editedFields.has(field))
        );
        return [...guesses, ...calendarUrl.checkEvent(event)];
      }

      function updateWarnings() {
        const currentEvent = { ...events[index], ...readEvent() };
        if (noEventNotice) noEventNotice.hidden = eventParser.looksLikeEvent(currentEvent);
        const warnings = currentWarnings(currentEvent);
        checksList.replaceChildren(
          el("li", { className: "checks-title" }, ["Check before adding"]),
          ...warnings.map((warning) => el("li", {}, [svgIcon(ALERT_ICON), el("span", {}, [warning.message])]))
        );
        // "No event found" already says what's missing, until the user starts filling in the card.
        checksList.hidden = warnings.length === 0 || (noEventFound && editedFields.size === 0);
        // One name for the main action; the line beside it says whether it saves or opens a Calendar tab.
        submitButton.textContent = "Add to Calendar";
        const fieldsWithWarnings = new Set(warnings.map((warning) => warning.field));
        fields.title.setAttribute("aria-invalid", String(fieldsWithWarnings.has("title")));
        fields.date.setAttribute("aria-invalid", String(fieldsWithWarnings.has("date") && !fields.date.value));
      }

      /** @param {EventDraft} event */
      function updateBadges(event) {
        const badge = (icon, label) => el("span", { className: "badge-chip" }, [svgIcon(icon), label]);
        const list = [badge(source === "highlight" ? HIGHLIGHT_ICON : PREVIEW_ICON, SOURCE_LABELS[source] ?? "")];
        if (event.fromPage) list.push(badge(SPARKLE_ICON, "Event page details"));
        if (readFromImage) list.push(badge(TEXT_ICON, "Read with OCR"));
        if (oneClick) list.push(badge(BOLT_ICON, "One-click add"));
        badges.replaceChildren(...list);
      }

      // ---------- Reminders, travel time, and conflicts ----------

      /** @param {string} category */
      function currentReminders(category) {
        return reminders
          ? reminders.remindersFor(category, calendar?.preferences?.reminders ?? reminders.sanitizePresets(null))
          : null;
      }

      function updateReminderLine() {
        if (!reminders || !oneClick) return;
        const category = categoryPicker.getValue();
        reminderText.textContent = `Reminders: ${reminders.describe(currentReminders(category))} · ${categories.categoryLabel(category)} preset`;
      }

      /** The travel toggle shows for timed events at an address. */
      function updateTravel() {
        const offCampus = Boolean(travel?.looksOffCampus(fields.location.value));
        const timed = !fields.allDay.checked && Boolean(fields.startTime.value);
        travelRow.hidden = !(offCampus && timed) || Boolean(events[index]?.recurrenceRules?.length);
      }

      // Like duplicates, conflict checks ask the background, debounced, and only the latest answer counts.
      let conflictTimer = 0;
      let conflictRequest = 0;
      function updateConflicts() {
        const requestId = ++conflictRequest;
        clearTimeout(conflictTimer);
        conflictNotice.hidden = true;
        conflictNotice.textContent = "";
        if (!oneClick || !calendar?.preferences?.checkConflicts) return;
        conflictTimer = window.setTimeout(async () => {
          const event = readEvent();
          const message = event.date && !event.allDay ? await findConflicts(event, calendarSelect.value) : "";
          if (requestId !== conflictRequest) return;
          conflictNotice.textContent = message;
          conflictNotice.hidden = !message;
        }, CONFLICT_CHECK_DELAY_MS);
      }

      /** Marks the date and start time amber when the text left them unsure, with the other choices it mentions. */
      function updateUnsure(event) {
        const found = alternatives ? alternatives.alternativesFor(event) : { date: [], startTime: [] };
        const guessed = new Set((event.checks ?? []).map((check) => check.field));
        dateChoice.set(found.date, fields.date.value);
        timeChoice.set(fields.allDay.checked ? [] : found.startTime, fields.startTime.value);
        fields.date.classList.toggle("unsure", found.date.length > 1 || guessed.has("date"));
        fields.startTime.classList.toggle("unsure", found.startTime.length > 1 || guessed.has("startTime"));
      }

      /** @param {EventDraft} event */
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
        repeat.select.disabled = Boolean(event.recurrenceRules?.length);
        repeat.until.disabled = Boolean(event.recurrenceRules?.length);
        if (event.recurrenceRules?.length) {
          statusNotice.textContent =
            "Imported recurrence and holiday exclusions are preserved. Edit the series and add travel time in Google Calendar after saving.";
          statusNotice.hidden = false;
        }
        categoryPicker.setValue(event.category);
        learnedHint.hidden = !(event.categoryLearned && event.category === event.suggestedCategory);
        fields.title.removeAttribute("aria-invalid");
        fields.date.removeAttribute("aria-invalid");
        syncAllDay();
        syncRepeat();
        rememberStart();
        editedFields = new Set();
        updateBadges(event);
        updateGlance();
        updateDuplicate();
        updateWarnings();
        updateUnsure(event);
        updateTravel();
        const stored = /** @type {any} */ (event).travelMinutes;
        travelToggle.checked = stored === undefined ? travelAutoOn : stored > 0;
        updateReminderLine();
        conflictNotice.hidden = true;
        updateConflicts();
      }

      function readEvent() {
        const allDay = fields.allDay.checked;
        return {
          ...(events[index].aiExtracted ? { aiExtracted: true } : {}),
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
          travelMinutes: travelRow.hidden || !travelToggle.checked ? 0 : travelMinutes,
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
        } else if (date && startTime && !endTime && !events[index].aiExtracted) {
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
        if (events[index].added)
          pagerLabel.append(el("span", { className: "added" }, [oneClick ? "✓ Saved" : "✓ Opened"]));
        const pendingCount = pendingEvents().length;
        addAllButton.hidden = !many || pendingCount < 2;
        const action = oneClick ? "Save" : "Open";
        addAllButton.textContent = confirmedAddAll
          ? `${action} all ${pendingCount} anyway`
          : `${action} all ${pendingCount} in Calendar`;
      }

      function saveCurrent() {
        events[index] = { ...events[index], ...readEvent() };
      }
      function persistDraft() {
        if (calendar?.locale?.saveDrafts === false) return;
        if (!closed) saveCurrent();
        const pending = pendingEvents().map((event) => ({ ...event }));
        draftQueue = draftQueue
          .catch(() => {})
          .then(async () => {
            const response = pending.length
              ? await global.SnapCal.calendarActions?.saveDraft(draftId, pending, source)
              : await global.SnapCal.calendarActions?.completeDraft(draftId);
            recoveryNote.textContent =
              response?.ok === false
                ? "Draft recovery failed. Keep this card open or export an .ics copy."
                : "Draft saved on this device for 7 days.";
          })
          .catch(() => {
            recoveryNote.textContent = "Draft recovery unavailable. Export .ics to keep a copy.";
          });
      }

      /** @param {number} nextIndex */
      function show(nextIndex) {
        const direction = nextIndex >= index ? "slide-next" : "slide-previous";
        index = nextIndex;
        fill(events[index]);
        showError("");
        syncPager();
        if (events.length > 1) {
          form.classList.remove("slide-next", "slide-previous");
          void form.offsetWidth; // restart the animation
          form.classList.add(direction);
        }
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

      function setBusy(busy, saves = oneClick) {
        submitting = busy;
        form.setAttribute("aria-busy", String(busy));
        submitButton.disabled = busy || recoveryRequired;
        addAllButton.disabled = busy || recoveryRequired;
        submitButton.classList.toggle("busy", busy);
        if (busy) {
          submitButton.textContent = saves ? "Saving…" : "Opening…";
          addAllButton.textContent = saves ? "Saving…" : "Opening…";
        } else {
          delete card.dataset.saveState;
          submitButton.classList.remove("save-complete");
          addAllButton.classList.remove("save-complete");
          updateWarnings();
          syncPager();
        }
      }

      function close() {
        if (closing) return;
        closing = true;
        clearTimeout(draftTimer);
        if (!closed) persistDraft();
        closed = true;
        if (closeActive === close) closeActive = null;
        document.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("resize", keepCardInView);
        window.removeEventListener("pagehide", persistDraft);
        clearTimeout(duplicateTimer);
        clearTimeout(conflictTimer);
        duplicateRequest++;
        conflictRequest++;
        const ownedFocus = document.activeElement === host;
        const finish = () => {
          const wasCurrent = document.getElementById(HOST_ID) === host;
          host.remove();
          resolve();
          if (ownedFocus && wasCurrent)
            requestAnimationFrame(() => {
              if (!document.getElementById(HOST_ID) && opener?.isConnected && document.activeElement === document.body)
                opener.focus({ preventScroll: true });
            });
        };
        const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced || document.visibilityState === "hidden" || !host.isConnected) return finish();
        host.inert = true;
        const exit = card.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(.98)" },
          ],
          { duration: 160, easing: "ease-out", fill: "forwards" }
        );
        // Closing must still finish if the tab becomes hidden while its animation is running.
        Promise.race([exit.finished.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 220))]).then(finish);
      }

      /**
       * The event without the card's own bookkeeping.
       * @param {EventDraft & { added?: boolean }} event
       */
      const forCalendar = ({ added: _added, ...event }) => event;

      /** The card's calendar and color picks, for one-click add. */
      const submitOptions = () => ({
        ...(oneClick
          ? { calendarId: calendarSelect.value, colorId: colorSelect.value, expectedEmail: calendar?.email || "" }
          : {}),
        openOnly: !oneClick,
        saveOnly: oneClick,
        onProgress: (progress) => {
          statusNotice.hidden = false;
          statusNotice.textContent = `${progress.completed} of ${progress.total} saved. You can recover this batch in Drafts & History.`;
        },
      });

      /** Confirm success only after the actual Calendar request resolves. */
      async function confirmSave(saves, button = submitButton) {
        if (closed) return;
        card.dataset.saveState = saves ? "saved" : "opened";
        button.classList.remove("busy");
        button.classList.toggle("save-complete", saves);
        button.textContent = saves ? "✓ Saved" : "✓ Opened";
        statusNotice.hidden = false;
        statusNotice.textContent = saves
          ? "Saved to your calendar."
          : "Opened in Google Calendar. Save it there to finish.";
        if (document.visibilityState !== "hidden") await new Promise((resolve) => setTimeout(resolve, 650));
      }

      /** @param {{ openInstead?: boolean }} [choice] openInstead: a Calendar tab, even with one-click add */
      async function addCurrent({ openInstead = false } = {}) {
        if (submitting || recoveryRequired) return;
        const saves = oneClick && !openInstead;
        // Keep what the card doesn't show (where the event came from, the suggested category, …).
        const event = { ...forCalendar(events[index]), ...readEvent() };
        if (!calendarUrl.canOpenDirectly(event)) {
          showError("Add an event title and valid date first.");
          (!event.title ? fields.title : fields.date).focus();
          return;
        }
        setBusy(true, saves);
        showError("");
        try {
          await onSubmit([event], saves ? submitOptions() : { ...submitOptions(), openOnly: true, saveOnly: false });
          events[index] = { ...event, added: true };
          persistDraft();
          const next = events.findIndex((candidate) => !candidate.added);
          await confirmSave(saves);
          if (closed) return;
          if (next === -1) return close();
          show(next);
          statusNotice.textContent = `${saves ? "Saved" : "Opened"} “${event.title}”. ${pendingEvents().length} to go.`;
          statusNotice.hidden = false;
        } catch (error) {
          if (error.pendingEvents?.length) {
            events[index] = { ...event, ...error.pendingEvents[0] };
            persistDraft();
          }
          if (error.jobId && !["batch", "auth", "scope", "setup", "invalid"].includes(error.code))
            recoveryRequired = true;
          showError(error instanceof Error ? error.message : String(error));
        } finally {
          setBusy(false);
        }
      }

      // The first click on "Add all" stops at any event that needs a look; the second adds them as they are.
      let confirmedAddAll = false;

      async function addAll() {
        if (submitting || recoveryRequired) return;
        saveCurrent();
        const pending = events.flatMap((event, eventIndex) => (event.added ? [] : [{ event, eventIndex }]));
        const invalid = pending.find(({ event }) => !calendarUrl.canOpenDirectly(event));
        if (invalid) {
          show(invalid.eventIndex);
          showError("Add an event title and valid date first.");
          (!invalid.event.title ? fields.title : fields.date).focus();
          return;
        }
        if (!confirmedAddAll) {
          const needsLook = pending.find(
            ({ event }) => calendarUrl.checkEvent(event).length > 0 || event.checks?.length
          );
          if (needsLook) {
            confirmedAddAll = true;
            show(needsLook.eventIndex);
            addAllButton.textContent = `${oneClick ? "Save" : "Open"} all ${pending.length} anyway`;
            statusNotice.textContent = `Event ${needsLook.eventIndex + 1} needs a look. Fix it, or add them all as they are.`;
            statusNotice.hidden = false;
            return;
          }
        }
        setBusy(true);
        showError("");
        try {
          await onSubmit(
            pending.map(({ event }) => forCalendar(event)),
            submitOptions()
          );
          for (const event of events) event.added = true;
          persistDraft();
          await confirmSave(oneClick, addAllButton);
          close();
        } catch (error) {
          const openedCount = Math.min(error.openedEvents?.length || 0, pending.length);
          if (error.pendingEvents?.length) {
            for (const [offset, event] of error.pendingEvents.entries())
              events[pending[openedCount + offset].eventIndex] = event;
            persistDraft();
          }
          if (openedCount) {
            for (const { eventIndex } of pending.slice(0, openedCount)) events[eventIndex].added = true;
            persistDraft();
            if (events[index].added) {
              const next = events.findIndex((event) => !event.added);
              if (next !== -1) show(next);
            }
          }
          if (error.jobId && !["batch", "auth", "scope", "setup", "invalid"].includes(error.code))
            recoveryRequired = true;
          const message = error instanceof Error ? error.message : String(error);
          showError(
            openedCount ? `${openedCount} events opened. ${message} Retry opens only the remaining events.` : message
          );
        } finally {
          setBusy(false);
        }
      }

      // Capture phase so page shortcuts don't swallow Esc / Cmd+Enter while the card is open.
      function onKeyDown(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (!sharePanel.element.hidden) {
            sharePanel.close();
            form.hidden = false;
            return;
          }
          close();
        } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.stopPropagation();
          // While writing a wrong-read report, the shortcut opens the report (once it's ready), never adds the event.
          if (event.composedPath().includes(reportDetails)) {
            if (!reportOpen.disabled) reportOpen.click();
            return;
          }
          addCurrent();
        }
      }

      // ---------- Moving the card out of the way ----------

      let cardDrag = null;

      function placeCard(left, top) {
        const rect = card.getBoundingClientRect();
        const maxLeft = window.innerWidth - rect.width - VIEWPORT_MARGIN_PX;
        const maxTop = window.innerHeight - Math.min(rect.height, 120) - VIEWPORT_MARGIN_PX;
        Object.assign(card.style, {
          left: `${Math.min(Math.max(VIEWPORT_MARGIN_PX, left), Math.max(VIEWPORT_MARGIN_PX, maxLeft))}px`,
          top: `${Math.min(Math.max(VIEWPORT_MARGIN_PX, top), Math.max(VIEWPORT_MARGIN_PX, maxTop))}px`,
          right: "auto",
        });
      }

      function keepCardInView() {
        if (card.style.left) {
          const rect = card.getBoundingClientRect();
          placeCard(rect.left, rect.top);
        }
      }

      header.addEventListener("pointerdown", (event) => {
        if (container || event.button !== 0 || event.target.closest("button")) return;
        const rect = card.getBoundingClientRect();
        cardDrag = { offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
        header.setPointerCapture(event.pointerId);
        card.classList.add("moving");
      });
      header.addEventListener("pointermove", (event) => {
        if (cardDrag) placeCard(event.clientX - cardDrag.offsetX, event.clientY - cardDrag.offsetY);
      });
      const endCardDrag = () => {
        cardDrag = null;
        card.classList.remove("moving");
      };
      header.addEventListener("pointerup", endCardDrag);
      header.addEventListener("pointercancel", endCardDrag);
      window.addEventListener("resize", keepCardInView);

      // ---------- Wiring ----------

      fields.date.addEventListener("change", onStartDateChange);
      fields.startTime.addEventListener("change", onStartTimeChange);
      fields.allDay.addEventListener("change", onAllDayChange);
      repeat.select.addEventListener("change", syncRepeat);
      // Keep the summary and the duplicate warning in step with every edit.
      for (const control of [fields.date, fields.startTime, fields.endDate, fields.endTime, fields.allDay]) {
        control.addEventListener("input", updateGlance);
        control.addEventListener("change", updateGlance);
      }
      for (const control of [timeZone.element, repeat.select, repeat.until]) {
        control.addEventListener("change", updateGlance);
      }
      fields.title.addEventListener("input", updateDuplicate);
      fields.date.addEventListener("change", updateDuplicate);
      // Typing in an unsure field means the user decided.
      for (const [control, choice] of [
        [fields.date, dateChoice],
        [fields.startTime, timeChoice],
      ]) {
        control.addEventListener("input", () => {
          control.classList.remove("unsure");
          choice.follow(control.value);
        });
      }
      for (const control of [fields.location, fields.startTime, fields.allDay]) {
        control.addEventListener("input", updateTravel);
        control.addEventListener("change", updateTravel);
      }
      for (const control of [
        fields.date,
        fields.startTime,
        fields.endDate,
        fields.endTime,
        fields.allDay,
        calendarSelect,
      ]) {
        control.addEventListener("change", updateConflicts);
      }
      categoryPicker.element.addEventListener("click", updateReminderLine);
      categoryPicker.element.addEventListener("keydown", () => queueMicrotask(updateReminderLine));
      calendarSelect.addEventListener("change", syncColorDot);
      colorSelect.addEventListener("change", syncColorDot);
      syncColorDot();
      for (const [name, control] of Object.entries(fields)) {
        control.addEventListener("input", () => editedFields.add(name));
        control.addEventListener("change", () => editedFields.add(name));
      }
      // Recheck after every edit (the field handlers above run first).
      form.addEventListener("input", updateWarnings);
      form.addEventListener("change", updateWarnings);
      for (const type of ["input", "change"])
        form.addEventListener(type, () => {
          clearTimeout(draftTimer);
          draftTimer = window.setTimeout(persistDraft, 250);
        });
      window.addEventListener("pagehide", persistDraft, { once: true });
      card.addEventListener("click", () => queueMicrotask(updateWarnings));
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
      closeActive = close;

      show(0);
      persistDraft();
      // Focus the first thing that still needs the user's attention.
      const firstEmptyField = [fields.title, fields.date].find((input) => !input.value);
      // Without scrolling: on the image page, the card sits in the page and shouldn't make it jump.
      (firstEmptyField ?? submitButton).focus({ preventScroll: true });
    });
  }

  (global.SnapCal ??= {}).eventPanel = { openEventPanel, closeOpenPanel: () => closeActive?.() };
})(globalThis);
