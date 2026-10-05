/**
 * Full-page crosshair overlay that lets the user drag out a rectangle,
 * like a screenshot tool. Resolves with the rectangle, or null if cancelled.
 */
(function (global) {
  "use strict";

  const MIN_SELECTION_SIZE_PX = 8;
  const HOST_ID = "snapcal-selection-overlay";

  const STYLES = `
    :host { all: initial; }
    .layer {
      position: fixed; inset: 0; z-index: 2147483646;
      cursor: crosshair; user-select: none;
      background: rgba(12, 26, 66, 0.38);
    }
    .layer.dragging { background: transparent; }
    .box {
      position: fixed; display: none; pointer-events: none;
      border: 2px solid #3b82f6; border-radius: 10px;
      background: rgba(59, 130, 246, 0.08);
      box-shadow: 0 0 0 100vmax rgba(12, 26, 66, 0.38), 0 0 0 6px rgba(59, 130, 246, 0.18);
    }
    .hint {
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
      padding: 9px 16px; border-radius: 999px;
      background: linear-gradient(135deg, #1e3a8a, #2563eb); color: #ffffff;
      font: 500 13px/1.4 Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
      box-shadow: 0 10px 30px -8px rgba(15, 35, 95, 0.6);
      border: 1px solid rgba(255, 255, 255, 0.18);
      pointer-events: none; white-space: nowrap;
    }
    .hint kbd {
      font: inherit; padding: 1px 6px; margin: 0 2px;
      border-radius: 4px; background: rgba(255, 255, 255, 0.16);
    }
  `;

  /**
   * Shows the overlay and waits for the user to drag a box or cancel.
   * @param {Document} [doc]
   * @returns {Promise<import("./text-extractor.js").Box|null>}
   */
  function selectRegion(doc = document) {
    return new Promise((resolve) => {
      const host = doc.createElement("div");
      host.id = HOST_ID;
      const root = host.attachShadow({ mode: "closed" });

      const style = doc.createElement("style");
      style.textContent = STYLES;

      const layer = doc.createElement("div");
      layer.className = "layer";

      const box = doc.createElement("div");
      box.className = "box";

      const hint = doc.createElement("div");
      hint.className = "hint";
      hint.append("Drag around an event · ");
      const escKey = doc.createElement("kbd");
      escKey.textContent = "Esc";
      hint.append(escKey, " to cancel");

      layer.append(box, hint);
      root.append(style, layer);
      doc.documentElement.append(host);

      let origin = null;

      const currentBox = (event) => ({
        left: Math.min(origin.x, event.clientX),
        top: Math.min(origin.y, event.clientY),
        right: Math.max(origin.x, event.clientX),
        bottom: Math.max(origin.y, event.clientY),
      });

      function finish(result) {
        doc.removeEventListener("keydown", onKeyDown, true);
        host.remove();
        resolve(result);
      }

      function onKeyDown(event) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      }

      layer.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        layer.setPointerCapture(event.pointerId);
        origin = { x: event.clientX, y: event.clientY };
        layer.classList.add("dragging");
        hint.hidden = true;
        Object.assign(box.style, {
          display: "block",
          left: `${origin.x}px`,
          top: `${origin.y}px`,
          width: "0",
          height: "0",
        });
      });

      layer.addEventListener("pointermove", (event) => {
        if (!origin) return;
        const { left, top, right, bottom } = currentBox(event);
        Object.assign(box.style, {
          left: `${left}px`,
          top: `${top}px`,
          width: `${right - left}px`,
          height: `${bottom - top}px`,
        });
      });

      layer.addEventListener("pointerup", (event) => {
        if (!origin) return;
        const selection = currentBox(event);
        const tooSmall =
          selection.right - selection.left < MIN_SELECTION_SIZE_PX ||
          selection.bottom - selection.top < MIN_SELECTION_SIZE_PX;
        finish(tooSmall ? null : selection);
      });

      doc.addEventListener("keydown", onKeyDown, true);
    });
  }

  (global.SnapCal ??= {}).selectionOverlay = { selectRegion };
})(globalThis);
