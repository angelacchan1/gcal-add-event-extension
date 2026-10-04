/**
 * Reads the visible text inside a rectangle on the page.
 *
 * Works on real page text (and image alt text). It cannot read pixels, so
 * text baked into images, canvases, or videos comes back empty.
 */
(function (global) {
  "use strict";

  // Pieces whose tops differ by more than this many pixels start a new line.
  const LINE_BREAK_THRESHOLD_PX = 6;
  const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);

  /**
   * @typedef {{ left: number, top: number, right: number, bottom: number }} Box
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
    return Array.from(doc.querySelectorAll("img[alt]"))
      .map((image) => ({ image, rect: image.getBoundingClientRect() }))
      .filter(({ image, rect }) => image.alt.trim() && overlaps(rect, selection))
      .map(({ image, rect }) => ({ text: image.alt.trim(), top: rect.top, left: rect.left }));
  }

  /**
   * Returns the text inside a viewport-relative rectangle, one visual line per line.
   * @param {Box} selection
   * @param {Document} [doc]
   * @returns {string}
   */
  function extractTextInBox(selection, doc = document) {
    return joinPiecesIntoLines([...collectTextNodes(selection, doc), ...collectImageAltText(selection, doc)]);
  }

  const api = { extractTextInBox, joinPiecesIntoLines };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).textExtractor = api;
})(globalThis);
