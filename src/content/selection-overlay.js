/**
 * Screenshot selection, two ways:
 *
 *  - Click to select: hovering highlights the event under the pointer (with
 *    a preview like "Fall Mixer · Fri, Oct 16, 7:00 PM"); one click picks it.
 *  - Drag: draw a box, then move it or resize it by its handles, and press
 *    Enter (or "Add event") to use it.
 *
 * Resolves with the chosen viewport box, or null if cancelled (Esc).
 * Lives in a closed shadow root so the page can't restyle or read it.
 */
(function (global) {
  "use strict";

  const { selectionGeometry: geometry, dateParser, eventParser } = global.SnapCal;

  // This file runs again for every snap. Close the overlay a previous run left open,
  // so a new snap always starts cleanly (and the old one can't keep listening).
  global.SnapCal.selectionOverlay?.cancel?.();
  let cancelActive = null;

  const HOST_ID = "snapcal-selection-overlay";
  const DRAG_THRESHOLD_PX = 5;
  const TARGET_PADDING_PX = 8;
  const MAX_ANCESTORS = 12;
  const MIN_CANDIDATE_WIDTH = 24;
  const MIN_CANDIDATE_HEIGHT = 16;
  const MAX_TEXT_FOR_PREVIEW = 900;
  const MAX_TARGET_SHARE = 0.6;
  const TAG_ROOM_PX = 44;
  const TOOLBAR_ROOM_PX = 56;
  const MEDIA_SELECTOR = "img, picture, canvas, video, svg, iframe, embed, object";
  const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

  // The box is outlined in the sky accent; labels are ink pills with mono key hints (see DESIGN.md).
  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    ${global.SnapCal.theme.cssVariables(".layer")}
    .layer {
      position: fixed; inset: 0; z-index: 2147483646;
      cursor: crosshair; user-select: none; touch-action: none;
      font: 500 13px/1.4 var(--font); color: var(--text);
      -webkit-font-smoothing: antialiased;
    }
    .scrim { position: fixed; inset: 0; background: var(--scrim); pointer-events: none; transition: opacity 160ms; }
    .layer.has-box .scrim { opacity: 0; }

    .box {
      position: fixed; display: none; pointer-events: none;
      border: 2px solid var(--accent); border-radius: var(--radius-md);
      background: color-mix(in srgb, var(--accent) 7%, transparent);
      box-shadow: 0 0 0 100vmax var(--scrim), 0 0 0 4px color-mix(in srgb, var(--accent) 22%, transparent);
      transition:
        left 150ms cubic-bezier(0.2, 0.8, 0.2, 1), top 150ms cubic-bezier(0.2, 0.8, 0.2, 1),
        width 150ms cubic-bezier(0.2, 0.8, 0.2, 1), height 150ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .box.dragging, .box.adjusting { transition: none; }
    .box.adjusting { pointer-events: auto; cursor: move; }

    /* Ink labels (white in dark mode) with a sky dot; the toolbar is a white surface. */
    .tag, .hint {
      background: var(--primary); color: var(--on-primary);
      box-shadow: var(--shadow-lg);
    }
    .toolbar {
      background: var(--surface); color: var(--text);
      border: 1px solid var(--hairline-strong); box-shadow: var(--shadow-lg);
    }
    .tag {
      position: absolute; left: -2px; bottom: calc(100% + 8px);
      display: flex; align-items: center; gap: 8px; max-width: min(460px, 80vw);
      padding: 5px 5px 5px 10px; border-radius: var(--radius-md);
      white-space: nowrap; pointer-events: none;
      animation: pop 160ms ease-out;
    }
    .tag::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
    .tag.below { top: calc(100% + 8px); bottom: auto; }
    .tag-text {
      overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; font-weight: 450;
      color: color-mix(in srgb, var(--on-primary) 78%, transparent); font-variant-numeric: tabular-nums;
    }
    .tag-text strong { font-weight: 600; color: var(--on-primary); }
    .tag-key, .hint kbd {
      flex: none; padding: 2px 6px; border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--on-primary) 14%, transparent); color: var(--on-primary);
      font: 500 10.5px/1.3 var(--font-mono); letter-spacing: 0.06em; text-transform: uppercase;
    }

    /* Handles are drawn small but have a 24px hit area (WCAG 2.5.8). */
    .handle {
      position: absolute; display: none; width: 24px; height: 24px; margin: -12px 0 0 -12px;
      border-radius: 50%; background: transparent;
    }
    .handle::after {
      content: ""; position: absolute; inset: 7px; border-radius: 3px;
      background: var(--surface); border: 2px solid var(--focus); box-shadow: var(--shadow-sm);
    }
    .box.adjusting .handle { display: block; }
    .handle[data-handle="nw"] { left: 0; top: 0; cursor: nwse-resize; }
    .handle[data-handle="n"] { left: 50%; top: 0; cursor: ns-resize; }
    .handle[data-handle="ne"] { left: 100%; top: 0; cursor: nesw-resize; }
    .handle[data-handle="e"] { left: 100%; top: 50%; cursor: ew-resize; }
    .handle[data-handle="se"] { left: 100%; top: 100%; cursor: nwse-resize; }
    .handle[data-handle="s"] { left: 50%; top: 100%; cursor: ns-resize; }
    .handle[data-handle="sw"] { left: 0; top: 100%; cursor: nesw-resize; }
    .handle[data-handle="w"] { left: 0; top: 50%; cursor: ew-resize; }

    .toolbar {
      position: fixed; display: none; align-items: center; gap: 4px; padding: 4px;
      border-radius: var(--radius-lg); cursor: default; animation: pop 160ms ease-out;
    }
    .toolbar.shown { display: flex; }
    .toolbar .size {
      padding: 0 8px; font: 500 11px/1 var(--font-mono); letter-spacing: 0.02em; color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .toolbar button {
      display: inline-flex; align-items: center; gap: 8px;
      min-height: 32px; padding: 6px 12px; border: 0; border-radius: var(--radius-md); cursor: pointer;
      font: inherit; font-weight: 550; color: var(--text-secondary); background: transparent;
    }
    .toolbar button:hover { background: var(--surface-muted); color: var(--text); }
    .toolbar button.primary { background: var(--primary); color: var(--on-primary); }
    .toolbar button.primary:hover { background: var(--primary-hover); }
    .toolbar button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .toolbar kbd {
      padding: 1px 5px; border-radius: 4px; font: 500 11px/1.3 var(--font-mono);
      background: color-mix(in srgb, currentColor 16%, transparent);
    }

    .hint {
      position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
      display: flex; align-items: center; gap: 7px;
      padding: 7px 10px 7px 12px; border-radius: var(--radius-lg);
      pointer-events: none; white-space: nowrap; font-size: 12.5px;
      animation: drop 200ms ease-out;
    }
    .hint::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
    .hint[hidden] { display: none; }
    .hint .dot { color: color-mix(in srgb, var(--on-primary) 45%, transparent); }

    @keyframes pop { from { opacity: 0; transform: scale(0.97); } }
    @keyframes drop { from { opacity: 0; transform: translate(-50%, -6px); } }
    @media (prefers-reduced-motion: reduce) {
      .box, .scrim { transition: none; }
      .tag, .toolbar, .hint { animation: none; }
    }
  `;

  const shortDate = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const shortTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  /** @param {DOMRect} rect */
  const rectToBox = (rect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });

  /**
   * @param {string} tag
   * @param {string} [className]
   * @param {Document} doc
   */
  function make(doc, tag, className = "") {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  /**
   * Shows the overlay and waits for the user to pick an area or cancel.
   * @param {Document} [doc]
   * @param {{ theme?: "system"|"light"|"dark" }} [options]
   * @returns {Promise<Box|null>}
   */
  function selectRegion(doc = document, { theme = "system" } = {}) {
    cancelActive?.();
    doc.getElementById(HOST_ID)?.remove(); // one left behind by an older version of the extension
    return new Promise((resolve) => {
      const view = doc.defaultView ?? window;
      const host = global.SnapCal.dom.uiHost(HOST_ID, doc);
      const root = host.attachShadow({ mode: "closed" });

      const style = make(doc, "style");
      style.textContent = STYLES;
      const layer = make(doc, "div", "layer");
      if (theme === "light" || theme === "dark") layer.dataset.theme = theme;
      const scrim = make(doc, "div", "scrim");
      const boxElement = make(doc, "div", "box");
      const tag = make(doc, "div", "tag");
      const tagText = make(doc, "span", "tag-text");
      const tagKey = make(doc, "span", "tag-key");
      tag.append(tagText, tagKey);
      boxElement.append(tag);
      for (const name of HANDLES) {
        const handle = make(doc, "div", "handle");
        handle.dataset.handle = name;
        boxElement.append(handle);
      }

      const toolbar = make(doc, "div", "toolbar");
      const sizeLabel = make(doc, "span", "size");
      const cancelButton = /** @type {HTMLButtonElement} */ (make(doc, "button"));
      cancelButton.type = "button";
      cancelButton.textContent = "Cancel";
      const useButton = /** @type {HTMLButtonElement} */ (make(doc, "button", "primary"));
      useButton.type = "button";
      const enterKey = make(doc, "kbd");
      enterKey.textContent = "↵";
      useButton.append("Add event", enterKey);
      toolbar.append(sizeLabel, cancelButton, useButton);

      const hint = make(doc, "div", "hint");
      const escKey = make(doc, "kbd");
      escKey.textContent = "Esc";
      const dot = () => Object.assign(make(doc, "span", "dot"), { textContent: "·" });
      hint.append("Click an event", dot(), "or drag around it", dot(), escKey, "to cancel");

      layer.append(scrim, boxElement, toolbar, hint);
      root.append(style, layer);
      doc.documentElement.append(host);

      /** "hover" → "pressing" → (click) done | "dragging" → "adjusting" → done */
      let mode = "hover";
      let box = null;
      let hoverTarget = null;
      let pressStart = null;
      let pressedWhileAdjusting = false;
      let gesture = null;
      let lastPoint = null;
      let frame = 0;
      const candidateCache = new WeakMap();

      const bounds = () => ({ width: view.innerWidth, height: view.innerHeight });

      // ---------- Finding the event under the pointer ----------

      /** @param {Element} element */
      function isBackgroundPicture(element) {
        const ownText = Array.from(element.childNodes).some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()
        );
        return !ownText && view.getComputedStyle(element).backgroundImage.includes("url(");
      }

      /** @param {Element} element */
      const visibleTextOf = (element) =>
        (element instanceof HTMLElement ? element.innerText : (element.textContent ?? "")).trim();

      /** @param {Element} element */
      function describeCandidate(element) {
        const rect = element.getBoundingClientRect();
        const area = rect.width * rect.height;
        let info = candidateCache.get(element);
        if (!info) {
          const isMedia = element.matches(MEDIA_SELECTOR) || isBackgroundPicture(element);
          const tooBig = area > view.innerWidth * view.innerHeight * MAX_TARGET_SHARE;
          // Reading innerText lays out the element, so skip it for pictures and huge containers.
          const text = isMedia || tooBig ? "" : visibleTextOf(element);
          const shortEnough = text.length > 0 && text.length <= MAX_TEXT_FOR_PREVIEW;
          const hasDate = shortEnough && dateParser.findDateRange(text).start !== null;
          info = {
            element,
            isMedia,
            text,
            textLength: tooBig ? Infinity : text.length,
            hasDate,
            eventCount: hasDate ? eventParser.parseEvents(text).length : 0,
            label: null,
          };
          candidateCache.set(element, info);
        }
        return { ...info, rect, area };
      }

      /**
       * The element under the point. Sites like Instagram lay an empty, see-through layer over each
       * picture (to block saving it), so a picture just beneath layers with no text of their own counts.
       * @param {number} x @param {number} y
       */
      function elementAt(x, y) {
        const stack = doc.elementsFromPoint(x, y).filter((element) => element !== host);
        const top = stack[0] ?? null;
        if (!top || top.matches(MEDIA_SELECTOR) || isBackgroundPicture(top) || visibleTextOf(top)) return top;
        for (const element of stack.slice(1)) {
          if (element.matches(MEDIA_SELECTOR) || isBackgroundPicture(element)) return element;
          // Text, or a layer that holds the picture (an ancestor), ends the search: it's what's pointed at.
          if (visibleTextOf(element) || element.contains(top)) break;
        }
        return top;
      }

      function labelFor(candidate) {
        const cached = candidateCache.get(candidate.element);
        if (cached?.label) return cached.label;
        let label = { title: "Read the text in this picture", detail: "" };
        if (!candidate.isMedia) {
          const draft = eventParser.parseEvent(candidate.text);
          const when = draft.date ? shortDate.format(dateParser.parseIsoDate(draft.date)) : "";
          const at = draft.startTime ? shortTime.format(new Date(`2000-01-01T${draft.startTime}`)) : "";
          label = { title: draft.title || "This event", detail: [when, at].filter(Boolean).join(", ") };
        }
        if (cached) cached.label = label;
        return label;
      }

      /** @param {{ x: number, y: number }} point */
      function updateHover(point) {
        const chain = [];
        let element = elementAt(point.x, point.y);
        for (let depth = 0; element && depth < MAX_ANCESTORS; depth += 1, element = element.parentElement) {
          if (element === doc.body || element === doc.documentElement) break;
          const rect = element.getBoundingClientRect();
          if (rect.width >= MIN_CANDIDATE_WIDTH && rect.height >= MIN_CANDIDATE_HEIGHT)
            chain.push(describeCandidate(element));
        }
        const index = geometry.chooseTarget(chain, view.innerWidth * view.innerHeight);
        const target = index === -1 ? null : chain[index];
        hoverTarget = target
          ? { box: geometry.padBox(rectToBox(target.rect), TARGET_PADDING_PX, bounds()), label: labelFor(target) }
          : null;
        box = hoverTarget?.box ?? null;
        render();
      }

      function scheduleHover(point) {
        lastPoint = point;
        if (frame) return;
        frame = view.requestAnimationFrame(() => {
          frame = 0;
          if (mode === "hover" && lastPoint) updateHover(lastPoint);
        });
      }

      // ---------- Drawing ----------

      function placeToolbar() {
        const { width, height } = bounds();
        const toolbarWidth = toolbar.offsetWidth || 260;
        let top = box.bottom + 12;
        if (top + TOOLBAR_ROOM_PX > height) top = box.top - TOOLBAR_ROOM_PX;
        if (top < 8) top = Math.max(8, box.bottom - TOOLBAR_ROOM_PX); // no room outside: sit inside the box
        const left = Math.min(Math.max(8, box.right - toolbarWidth), width - toolbarWidth - 8);
        Object.assign(toolbar.style, { top: `${top}px`, left: `${left}px` });
      }

      function render() {
        layer.classList.toggle("has-box", Boolean(box));
        boxElement.classList.toggle("dragging", mode === "dragging");
        boxElement.classList.toggle("adjusting", mode === "adjusting");
        toolbar.classList.toggle("shown", mode === "adjusting");
        if (!box) {
          boxElement.style.display = "none";
          return;
        }
        Object.assign(boxElement.style, {
          display: "block",
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${box.right - box.left}px`,
          height: `${box.bottom - box.top}px`,
        });

        const size = `${Math.round(box.right - box.left)} × ${Math.round(box.bottom - box.top)}`;
        const showTag = mode === "hover" ? Boolean(hoverTarget) : mode === "dragging";
        tag.hidden = !showTag;
        tag.style.display = showTag ? "" : "none";
        tag.classList.toggle("below", box.top < TAG_ROOM_PX);
        if (mode === "hover" && hoverTarget) {
          const title = make(doc, "strong");
          title.textContent = hoverTarget.label.title;
          tagText.replaceChildren(title, hoverTarget.label.detail ? ` · ${hoverTarget.label.detail}` : "");
          tagKey.textContent = "Click";
        } else if (mode === "dragging") {
          tagText.textContent = size;
          tagKey.textContent = "Release";
        }
        if (mode === "adjusting") {
          sizeLabel.textContent = size;
          placeToolbar();
        }
      }

      // ---------- Finishing ----------

      function finish(result) {
        if (cancelActive === cancel) cancelActive = null;
        if (frame) view.cancelAnimationFrame(frame);
        doc.removeEventListener("keydown", onKeyDown, true);
        view.removeEventListener("scroll", onScroll, true);
        host.remove();
        resolve(result);
      }

      const confirmBox = () => box && !geometry.isTooSmall(box) && finish(box);

      function backToHover(point) {
        mode = "hover";
        box = null;
        gesture = null;
        hint.hidden = false;
        if (point) updateHover(point);
        else render();
      }

      // ---------- Input ----------

      const pointOf = (event) => ({ x: event.clientX, y: event.clientY });
      const inside = (candidate, point) =>
        point.x >= candidate.left &&
        point.x <= candidate.right &&
        point.y >= candidate.top &&
        point.y <= candidate.bottom;

      layer.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        layer.setPointerCapture(event.pointerId);
        const point = pointOf(event);

        if (mode === "adjusting") {
          const handleNode = /** @type {HTMLElement|undefined} */ (
            event.composedPath().find((node) => node instanceof HTMLElement && node.dataset.handle)
          );
          const handle = handleNode?.dataset.handle;
          if (handle) gesture = { kind: "resize", handle, start: point, original: box };
          else if (inside(box, point)) gesture = { kind: "move", start: point, original: box };
          else {
            pressedWhileAdjusting = true;
            pressStart = point;
            mode = "pressing";
          }
          return;
        }
        pressedWhileAdjusting = false;
        pressStart = point;
        mode = "pressing";
      });

      layer.addEventListener("pointermove", (event) => {
        const point = pointOf(event);
        if (mode === "hover") return scheduleHover(point);

        if (mode === "pressing") {
          if (Math.hypot(point.x - pressStart.x, point.y - pressStart.y) < DRAG_THRESHOLD_PX) return;
          mode = "dragging";
          hint.hidden = true;
        }
        if (mode === "dragging") {
          box = geometry.clampBox(geometry.boxFromPoints(pressStart, point), bounds());
          render();
        } else if (mode === "adjusting" && gesture) {
          const dx = point.x - gesture.start.x;
          const dy = point.y - gesture.start.y;
          box =
            gesture.kind === "move"
              ? geometry.moveBox(gesture.original, dx, dy, bounds())
              : geometry.resizeBox(gesture.original, gesture.handle, dx, dy, bounds());
          render();
        }
      });

      layer.addEventListener("pointerup", (event) => {
        const point = pointOf(event);
        if (mode === "pressing") {
          // A click: pick the highlighted event, or leave an adjusted box behind.
          if (pressedWhileAdjusting) return backToHover(point);
          mode = "hover";
          if (hoverTarget) return finish(hoverTarget.box);
          return updateHover(point);
        }
        if (mode === "dragging") {
          if (geometry.isTooSmall(box)) return backToHover(point);
          mode = "adjusting";
          render();
          useButton.focus({ preventScroll: true });
          return;
        }
        gesture = null;
      });

      layer.addEventListener("dblclick", (event) => {
        if (mode === "adjusting" && box && inside(box, pointOf(event))) confirmBox();
      });

      // The toolbar's own clicks shouldn't start a new box.
      toolbar.addEventListener("pointerdown", (event) => event.stopPropagation());
      cancelButton.addEventListener("click", () => finish(null));
      useButton.addEventListener("click", confirmBox);

      function onKeyDown(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
        } else if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          if (mode === "adjusting") confirmBox();
          else if (mode === "hover" && hoverTarget) finish(hoverTarget.box);
        }
      }

      function onScroll() {
        if (mode === "hover" && lastPoint) scheduleHover(lastPoint);
      }

      const cancel = () => finish(null);
      cancelActive = cancel;
      doc.addEventListener("keydown", onKeyDown, true);
      view.addEventListener("scroll", onScroll, true);
      render();
    });
  }

  (global.SnapCal ??= {}).selectionOverlay = { selectRegion, cancel: () => cancelActive?.() };
})(globalThis);
