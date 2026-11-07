/**
 * Small interactive parts of the event card, kept here so event-panel.js stays readable:
 *  - time scrubbing: drag the "Starts"/"Ends" label sideways to move the time in 15-minute steps
 *  - the "also mentioned" button that cycles through other dates and times in the text
 *  - the share sheet: a Google Calendar link and its QR code
 *  - the card-to-calendar flight after adding
 *  - the "Added · Undo · Open" toast for one-click adds
 *
 * Everything is built with DOM methods (never innerHTML with page text), and every animation
 * is skipped when the user prefers reduced motion.
 */
(function (global) {
  "use strict";

  const { dom, share } = global.SnapCal;
  const { el } = dom;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const STEP_MINUTES = 15;
  const PIXELS_PER_STEP = 12;
  const TOAST_HOST_ID = "snapcal-added-toast";
  const TOAST_MS = 9000;

  const prefersReducedMotion = () => global.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  /** @param {string} time HH:MM */
  const toMinutes = (time) => {
    const [hours, minutes] = String(time || "09:00")
      .split(":")
      .map(Number);
    return hours * 60 + minutes;
  };
  /** @param {number} total */
  const toClock = (total) => {
    const clamped = Math.min(23 * 60 + 45, Math.max(0, total));
    return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
  };
  /** "19:30" → "7:30 PM" */
  const clockLabel = (time) =>
    new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
      new Date(`2000-01-01T${time}:00`)
    );

  /** Sets a field the way typing would, so the card's own listeners keep everything in step. */
  function setValue(input, value) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * Makes a label a scrubber for a time field: drag sideways, or focus it and use the arrow keys,
   * to move the time in 15-minute steps (snapped to the quarter hour), with a bubble showing the time.
   * @param {HTMLElement} handle
   * @param {HTMLInputElement} input
   * @param {string} what "start time" or "end time", for screen readers
   */
  function makeTimeScrubber(handle, input, what) {
    const bubble = el("span", { className: "scrub-bubble", "aria-hidden": "true" });
    handle.classList.add("scrub");
    handle.tabIndex = 0;
    handle.setAttribute("role", "button");
    // Starts with the visible word ("Starts"), so voice control finds it.
    handle.setAttribute(
      "aria-label",
      `${handle.textContent.trim()}: drag sideways, or use the arrow keys, to change the ${what} in 15-minute steps`
    );
    handle.title = "Drag to change the time";
    handle.append(bubble);

    const snap = (minutes) => Math.round(minutes / STEP_MINUTES) * STEP_MINUTES;
    let drag = null;

    function show(time) {
      bubble.textContent = clockLabel(time);
      handle.classList.add("scrubbing");
    }
    function step(steps) {
      if (input.disabled || input.closest("form")?.classList.contains("all-day")) return;
      const next = toClock(snap(toMinutes(input.value)) + steps * STEP_MINUTES);
      if (next !== input.value) {
        setValue(input, next);
        handle.classList.remove("tick");
        void handle.offsetWidth; // restart the little pulse
        handle.classList.add("tick");
      }
      show(next);
    }

    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation(); // don't start moving the whole card
      handle.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, start: snap(toMinutes(input.value)), steps: 0 };
      show(input.value || "09:00");
    });
    handle.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const steps = Math.round((event.clientX - drag.x) / PIXELS_PER_STEP);
      if (steps === drag.steps) return;
      drag.steps = steps;
      const next = toClock(drag.start + steps * STEP_MINUTES);
      if (next !== input.value) setValue(input, next);
      show(next);
    });
    const end = () => {
      drag = null;
      handle.classList.remove("scrubbing");
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("keydown", (event) => {
      const steps = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!steps) return;
      event.preventDefault();
      step(steps);
    });
    handle.addEventListener("blur", () => handle.classList.remove("scrubbing"));
  }

  /**
   * A button for an unsure field: "Also: Oct 21" that switches the field to the next date or time
   * the text mentions. Hidden when there's nothing else to offer.
   * @param {(value: string) => string} format
   * @param {(value: string) => void} apply sets the field
   */
  function createAlternativeButton(format, apply) {
    let list = [];
    let current = "";
    const label = el("span", {});
    const button = el("button", { type: "button", className: "alt-button", hidden: true }, [
      el("span", { className: "alt-icon", "aria-hidden": "true" }, ["↻"]),
      label,
    ]);
    function render() {
      const next = list[(list.indexOf(current) + 1) % list.length];
      label.textContent = `Also mentioned: ${format(next)}`;
      button.setAttribute("aria-label", `The text also mentions ${format(next)}. Switch to it.`);
    }
    button.addEventListener("click", () => {
      current = list[(list.indexOf(current) + 1) % list.length];
      apply(current);
      render();
    });
    return {
      element: button,
      /** @param {string[]} choices @param {string} value */
      set(choices, value) {
        list = choices;
        current = value;
        button.hidden = list.length < 2;
        if (!button.hidden) render();
      },
      /** @param {string} value the field's value after the user typed in it */
      follow(value) {
        current = value;
        if (!button.hidden) render();
      },
    };
  }

  /** @param {number} size @param {string} path */
  function qrSvg(size, path) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    svg.setAttribute("class", "qr");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "QR code for the event link");
    svg.setAttribute("shape-rendering", "crispEdges");
    const background = document.createElementNS(SVG_NS, "rect");
    background.setAttribute("width", String(size));
    background.setAttribute("height", String(size));
    background.setAttribute("fill", "#ffffff");
    const modules = document.createElementNS(SVG_NS, "path");
    modules.setAttribute("d", path);
    modules.setAttribute("fill", "#000000");
    svg.append(background, modules);
    return svg;
  }

  /** @param {string} text */
  async function copyText(text, fallbackInput) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      fallbackInput.select();
      document.execCommand("copy");
    }
  }

  /**
   * The share sheet: the event's "add to your calendar" link and a QR code friends can scan.
   * @param {{ onClose: () => void }} options
   */
  function createSharePanel({ onClose }) {
    const qrSlot = el("div", { className: "qr-slot" });
    const linkInput = el("input", {
      type: "text",
      readOnly: true,
      className: "share-link",
      "aria-label": "Event link",
    });
    const status = el("p", { className: "share-status", role: "status" });
    const copyButton = el("button", { type: "button", className: "button primary" }, ["Copy link"]);
    const downloadButton = el("button", { type: "button", className: "button tonal" }, ["Save QR code"]);
    const exportButton = el("button", { type: "button", className: "button primary", hidden: true }, [
      "Export series (.ics)",
    ]);
    let series = null;
    exportButton.addEventListener("click", () => {
      if (!series) return;
      try {
        global.SnapCal.calendarExport.download(share.sharedEvent(series), "shared-series.ics");
        status.textContent = "Series exported. Share the file to preserve repeats and exclusions.";
      } catch (error) {
        status.textContent = error.message;
      }
    });
    const backButton = el("button", { type: "button", className: "button secondary" }, ["Back"]);
    const element = el("section", { className: "share-sheet", hidden: true, "aria-label": "Share this event" }, [
      el("p", { className: "label" }, ["Share with friends"]),
      el("h3", { className: "share-title" }),
      qrSlot,
      el("p", { className: "share-hint" }, [
        "Anyone who scans or opens it can add the event to their own Google Calendar.",
      ]),
      linkInput,
      status,
      el("div", { className: "share-actions" }, [backButton, downloadButton, copyButton, exportButton]),
    ]);
    let current = { url: "", title: "", size: 0, path: "" };

    copyButton.addEventListener("click", async () => {
      if (!current.url) return;
      await copyText(current.url, linkInput);
      status.textContent = "Link copied.";
    });
    downloadButton.addEventListener("click", () => {
      if (!current.path) return;
      const markup =
        `<svg xmlns="${SVG_NS}" viewBox="0 0 ${current.size} ${current.size}" width="${current.size * 10}" height="${current.size * 10}" shape-rendering="crispEdges">` +
        `<rect width="${current.size}" height="${current.size}" fill="#fff"/><path d="${current.path}" fill="#000"/></svg>`;
      const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
      const link = el("a", { href: url, download: share.fileNameFor(current.title, "svg") });
      document.documentElement.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = "QR code saved.";
    });
    backButton.addEventListener("click", onClose);

    return {
      element,
      /** @param {Partial<EventDraft>} event */
      open(event) {
        series = event.recurrenceRules?.length ? event : null;
        exportButton.hidden = !series;
        copyButton.hidden = linkInput.hidden = Boolean(series);
        downloadButton.hidden = true;
        qrSlot.replaceChildren();
        current = { url: "", title: event.title ?? "", size: 0, path: "" };
        element.querySelector(".share-title").textContent = event.title || "Untitled event";
        status.textContent = "";
        element.hidden = false;
        if (series) {
          linkInput.value = "";
          element.querySelector(".share-hint").textContent =
            "Share an .ics file to keep this series’ repeats and exclusions. Private notes are excluded.";
          exportButton.focus({ preventScroll: true });
          return;
        }
        element.querySelector(".share-hint").textContent =
          "Anyone who scans or opens it can add the event to their own Google Calendar.";
        let url;
        try {
          url = share.shareUrl(event);
        } catch (error) {
          linkInput.value = "";
          copyButton.hidden = linkInput.hidden = true;
          status.textContent = error.message;
          backButton.focus({ preventScroll: true });
          return;
        }
        current = { url, title: event.title ?? "", size: 0, path: "" };
        element.querySelector(".share-title").textContent = event.title || "Untitled event";
        linkInput.value = url;
        status.textContent = "";
        try {
          const { size, path } = share.qrPath(url);
          current = { ...current, size, path };
          qrSlot.replaceChildren(qrSvg(size, path));
          downloadButton.hidden = false;
        } catch (error) {
          qrSlot.replaceChildren(el("p", { className: "share-hint" }, [error.message]));
          downloadButton.hidden = true;
        }
        element.hidden = false;
        copyButton.focus({ preventScroll: true });
      },
      close() {
        element.hidden = true;
      },
    };
  }

  /**
   * After adding: the card turns into a calendar tile for the event's day and flies to the
   * top-right corner, toward the toolbar button. Resolves when it has landed.
   * @param {HTMLElement} card
   * @param {string} isoDate
   * @returns {Promise<void>}
   */
  async function flyToCalendar(card, isoDate) {
    // A hidden page (the Calendar tab just opened in front) doesn't run animations, so don't wait on one.
    if (prefersReducedMotion() || typeof card.animate !== "function" || document.visibilityState === "hidden") return;
    /** Waits for an animation, but never longer than `ms` (animations pause if the page gets hidden). */
    const settled = (animation, ms) =>
      Promise.race([animation.finished.catch(() => {}), new Promise((resolve) => setTimeout(resolve, ms))]);
    const [year, month, day] = String(isoDate || "")
      .split("-")
      .map(Number);
    const date = year ? new Date(year, month - 1, day) : new Date();
    const tile = el("div", { className: "landing-tile", "aria-hidden": "true" }, [
      el("span", { className: "tile-month" }, [new Intl.DateTimeFormat(undefined, { month: "short" }).format(date)]),
      el("span", { className: "tile-day" }, [String(date.getDate())]),
      el("span", { className: "tile-check" }, ["✓"]),
    ]);
    card.append(tile);
    const rect = card.getBoundingClientRect();
    const targetX = window.innerWidth - 44 - (rect.left + rect.width / 2);
    const targetY = 10 - (rect.top + rect.height / 2);
    await settled(
      tile.animate(
        [
          { opacity: 0, transform: "scale(0.92)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" }
      ),
      400
    );
    const shrink = Math.max(0.08, 64 / Math.max(rect.width, 1));
    const flight = card.animate(
      [
        { transform: "translate(0, 0) scale(1)", borderRadius: "16px", opacity: 1 },
        {
          transform: `translate(${targetX * 0.35}px, ${targetY * 0.2}px) scale(${shrink * 2.2})`,
          borderRadius: "28px",
          opacity: 1,
          offset: 0.45,
        },
        { transform: `translate(${targetX}px, ${targetY}px) scale(${shrink * 0.5})`, borderRadius: "40px", opacity: 0 },
      ],
      { duration: 600, easing: "cubic-bezier(0.55, 0, 0.1, 1)", fill: "forwards" }
    );
    await settled(flight, 1000);
  }

  const TOAST_STYLES = `
    :host { all: initial; }
    ${global.SnapCal.theme.cssVariables(".toast")}
    .toast {
      position: fixed; left: 50%; bottom: 24px; z-index: 2147483647; transform: translateX(-50%);
      display: flex; align-items: center; gap: 6px; max-width: calc(100vw - 32px);
      padding: 8px 8px 8px 16px; border-radius: 999px;
      background: color-mix(in srgb, var(--primary) 88%, transparent); color: var(--on-primary);
      -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
      box-shadow: 0 18px 48px -18px rgba(0, 0, 0, 0.55);
      font: 500 14px/1.4 var(--font); -webkit-font-smoothing: antialiased;
      animation: rise 420ms cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .check { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: #34a853; color: #fff; font-size: 13px; }
    .text { margin-right: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    button {
      min-height: 32px; padding: 0 14px; border: 0; border-radius: 999px; cursor: pointer;
      background: color-mix(in srgb, var(--on-primary) 14%, transparent); color: inherit; font: inherit; font-weight: 600;
    }
    button:hover { background: color-mix(in srgb, var(--on-primary) 24%, transparent); }
    button:focus-visible { outline: 2px solid #4285f4; outline-offset: 2px; }
    @keyframes rise { from { opacity: 0; transform: translate(-50%, 16px) scale(0.96); } }
    @media (prefers-reduced-motion: reduce) { .toast { animation: none; } }
  `;

  /**
   * "Added to Google Calendar · Undo · Open" at the bottom of the page.
   * @param {string} message
   * @param {{ theme?: string, actions: Array<{ label: string, run: () => void | Promise<void> }> }} options
   * @returns {{ close: () => void, setMessage: (text: string) => void }}
   */
  function showAddedToast(message, { theme = "system", actions }) {
    document.getElementById(TOAST_HOST_ID)?.remove();
    const host = global.SnapCal.dom.uiHost(TOAST_HOST_ID);
    const root = host.attachShadow({ mode: "closed" });
    const text = el("span", { className: "text" }, [message]);
    const toast = el(
      "div",
      { className: "toast", role: "status", "data-theme": theme === "system" ? undefined : theme },
      [
        el("span", { className: "check", "aria-hidden": "true" }, ["✓"]),
        text,
        ...actions.map(({ label, run }) => {
          const button = el("button", { type: "button" }, [label]);
          button.addEventListener("click", () => {
            clearTimeout(timer);
            Promise.resolve(run()).catch((error) => {
              text.textContent = error.message;
            });
          });
          return button;
        }),
      ]
    );
    root.append(el("style", { textContent: TOAST_STYLES }), toast);
    document.documentElement.append(host);
    let timer = setTimeout(() => host.remove(), TOAST_MS);
    return {
      close: () => host.remove(),
      setMessage(next) {
        text.textContent = next;
        toast.querySelectorAll("button").forEach((button) => button.remove());
        clearTimeout(timer);
        timer = setTimeout(() => host.remove(), 4000);
      },
    };
  }

  (global.SnapCal ??= {}).cardWidgets = {
    makeTimeScrubber,
    createAlternativeButton,
    createSharePanel,
    flyToCalendar,
    showAddedToast,
    clockLabel,
  };
})(globalThis);
