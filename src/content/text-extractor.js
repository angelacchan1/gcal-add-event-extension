/**
 * Reads the visible text inside a rectangle on the page, including frames
 * from the same site, and measures how much of the rectangle is pictures.
 *
 * Works on real page text (and image alt text). It cannot read pixels:
 * text baked into images, canvases, or videos is left to OCR (see main.js).
 */
(function (global) {
  "use strict";

  // Pieces whose tops differ by more than this many pixels start a new line.
  const LINE_BREAK_THRESHOLD_PX = 6;
  const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
  const MEDIA_SELECTOR = "img, picture, canvas, video, svg, iframe, embed, object";
  const COVERAGE_SAMPLES_PER_SIDE = 6;

  /**
   * @typedef {{ text: string, top: number, left: number }} TextPiece
   */

  /**
   * @param {DOMRect} rect
   * @param {Box} selection
   */
  function overlaps(rect, selection) {
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.left < selection.right &&
      rect.right > selection.left &&
      rect.top < selection.bottom &&
      rect.bottom > selection.top
    );
  }

  /**
   * Orders pieces top-to-bottom, left-to-right, and joins them into lines.
   * Exported separately because it's pure and worth unit testing.
   *
   * @param {TextPiece[]} pieces
   * @returns {string}
   */
  function joinPiecesIntoLines(pieces) {
    // Group pieces into visual lines first, then order each line left-to-right.
    // (Sorting by top alone misorders pieces that sit a pixel apart on one line.)
    const lines = [];
    for (const piece of [...pieces].sort((a, b) => a.top - b.top)) {
      const currentLine = lines[lines.length - 1];
      if (currentLine && piece.top - currentLine.top <= LINE_BREAK_THRESHOLD_PX) currentLine.pieces.push(piece);
      else lines.push({ top: piece.top, pieces: [piece] });
    }

    return lines
      .map((line) =>
        line.pieces
          .sort((a, b) => a.left - b.left)
          .map((piece) => piece.text)
          .join(" ")
      )
      .join("\n")
      .replace(/[ \t]+/g, " ")
      .trim();
  }

  /**
   * @param {Box} selection
   * @param {Document} doc
   * @returns {TextPiece[]}
   */
  function collectTextNodes(selection, doc) {
    if (!doc.body) return [];
    const pieces = [];
    const range = doc.createRange();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || SKIPPED_TAGS.has(parent.tagName) || !node.textContent.trim()) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      range.selectNodeContents(node);
      const hit = Array.from(range.getClientRects()).find((rect) => overlaps(rect, selection));
      if (hit) pieces.push({ text: node.textContent.trim(), top: hit.top, left: hit.left });
    }
    return pieces;
  }

  /**
   * @param {Box} selection
   * @param {Document} doc
   * @returns {TextPiece[]}
   */
  function collectImageAltText(selection, doc) {
    return Array.from(/** @type {NodeListOf<HTMLImageElement>} */ (doc.querySelectorAll("img[alt]")))
      .map((image) => ({ image, rect: image.getBoundingClientRect() }))
      .filter(({ image, rect }) => image.alt.trim() && overlaps(rect, selection))
      .map(({ image, rect }) => ({ text: image.alt.trim(), top: rect.top, left: rect.left }));
  }

  /**
   * The document inside a frame, or null when it belongs to another site
   * (the browser doesn't let the extension read those; OCR covers them).
   * @param {HTMLIFrameElement} frame
   * @returns {Document|null}
   */
  function readableFrameDocument(frame) {
    try {
      return frame.contentDocument ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Text pieces in a document and, recursively, in its same-site frames.
   * Positions are converted to the outer document's viewport.
   *
   * @param {Box} selection viewport-relative to `doc`
   * @param {Document} doc
   * @param {number} depth guards against deeply nested frames
   * @returns {TextPiece[]}
   */
  function collectPieces(selection, doc, depth = 0) {
    const pieces = [...collectTextNodes(selection, doc), ...collectImageAltText(selection, doc)];
    if (depth >= 3) return pieces;

    for (const frame of /** @type {NodeListOf<HTMLIFrameElement>} */ (doc.querySelectorAll("iframe, frame"))) {
      const rect = frame.getBoundingClientRect();
      const innerDoc = overlaps(rect, selection) ? readableFrameDocument(frame) : null;
      if (!innerDoc) continue;
      // The frame's content starts inside its border and padding.
      const offsetX = rect.left + frame.clientLeft;
      const offsetY = rect.top + frame.clientTop;
      const innerSelection = {
        left: selection.left - offsetX,
        top: selection.top - offsetY,
        right: selection.right - offsetX,
        bottom: selection.bottom - offsetY,
      };
      for (const piece of collectPieces(innerSelection, innerDoc, depth + 1)) {
        pieces.push({ ...piece, top: piece.top + offsetY, left: piece.left + offsetX });
      }
    }
    return pieces;
  }

  /**
   * Returns the text inside a viewport-relative rectangle, one visual line per line.
   * @param {Box} selection
   * @param {Document} [doc]
   * @returns {string}
   */
  function extractTextInBox(selection, doc = document) {
    return joinPiecesIntoLines(collectPieces(selection, doc));
  }

  /**
   * @param {Element|null} element
   * @param {Window} view
   */
  function isPicture(element, view) {
    if (!element) return false;
    if (element.closest(MEDIA_SELECTOR)) return true;
    // Flyers are often a background image on a plain box with no text of its own.
    const hasOwnText = Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()
    );
    return !hasOwnText && view.getComputedStyle(element).backgroundImage.includes("url(");
  }

  /**
   * Share of the rectangle covered by pictures, frames, canvases, or video,
   * estimated by checking a grid of points.
   * @param {Box} selection
   * @param {Document} [doc]
   * @returns {number} 0 to 1
   */
  function pictureCoverage(selection, doc = document) {
    const view = doc.defaultView ?? window;
    const width = selection.right - selection.left;
    const height = selection.bottom - selection.top;
    let hits = 0;
    for (let row = 0; row < COVERAGE_SAMPLES_PER_SIDE; row += 1) {
      for (let column = 0; column < COVERAGE_SAMPLES_PER_SIDE; column += 1) {
        const x = selection.left + ((column + 0.5) / COVERAGE_SAMPLES_PER_SIDE) * width;
        const y = selection.top + ((row + 0.5) / COVERAGE_SAMPLES_PER_SIDE) * height;
        if (isPicture(doc.elementFromPoint(x, y), view)) hits += 1;
      }
    }
    return hits / COVERAGE_SAMPLES_PER_SIDE ** 2;
  }

  const api = { extractTextInBox, pictureCoverage, joinPiecesIntoLines };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).textExtractor = api;
})(globalThis);
