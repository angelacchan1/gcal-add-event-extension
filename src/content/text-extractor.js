/**
 * Reads the visible text inside a rectangle on the page, including frames
 * from the same site, and measures how much of the rectangle is pictures.
 *
 * Works on real page text, and reads image alt text separately. It cannot read
 * pixels: text baked into images, canvases, or videos is left to OCR (see main.js).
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
   * Whether an element is on show where it meets the selection, not covered by something else, like
   * the profile under a post opened as a pop-up on Instagram (its captions would be read as well).
   * @param {Element} element
   * @param {DOMRect} rect a box of the element's that overlaps the selection
   * @param {Box} selection
   * @param {Document} doc
   */
  function isUncovered(element, rect, selection, doc) {
    const view = doc.defaultView ?? window;
    const x = (Math.max(rect.left, selection.left, 0) + Math.min(rect.right, selection.right, view.innerWidth)) / 2;
    const y = (Math.max(rect.top, selection.top, 0) + Math.min(rect.bottom, selection.bottom, view.innerHeight)) / 2;
    const top = doc.elementFromPoint(x, y);
    // Off screen, nothing can be checked; and what's on top may be the element, inside it, or around it
    // (text that lets clicks through to its box).
    if (!top || top === element || element.contains(top) || top.contains(element)) return true;
    // A picture under a see-through layer is still on show.
    return element.matches(MEDIA_SELECTOR) && pictureAt(x, y, doc) === element;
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
      const rects = Array.from(range.getClientRects());
      const hit = rects.find((rect) => overlaps(rect, selection));
      if (!hit || !isUncovered(/** @type {Element} */ (node.parentElement), hit, selection, doc)) continue;
      if (
        rects.every(
          (rect) =>
            rect.left >= selection.left &&
            rect.right <= selection.right &&
            rect.top >= selection.top &&
            rect.bottom <= selection.bottom
        )
      ) {
        pieces.push({ text: node.textContent.trim(), top: hit.top, left: hit.left });
        continue;
      }
      // A text node can span an entire event list. Include only characters whose
      // painted centers lie in the selected rectangle, never the whole node.
      let text = "",
        first = null;
      const flush = () => {
        if (text.trim() && first) pieces.push({ text: text.trim(), top: first.top, left: first.left });
        text = "";
        first = null;
      };
      for (let offset = 0; offset < node.textContent.length; offset++) {
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
        const rect = range.getBoundingClientRect();
        const x = rect.left + rect.width / 2,
          y = rect.top + rect.height / 2;
        if (
          rect.height > 0 &&
          x >= selection.left &&
          x <= selection.right &&
          y >= selection.top &&
          y <= selection.bottom
        ) {
          if (first && Math.abs(first.top - rect.top) > 3) flush();
          first ||= rect;
          text += node.textContent[offset];
        } else flush();
      }
      flush();
    }
    return pieces;
  }

  // Descriptions social sites write for every photo: "Photo by Cornell CSA on September 04, 2026."
  // (the day it was posted, not an event's) and "May be an image of 2 people and text that says '…'"
  // (a guess at what's in it, then the words the site read in the picture).
  const POSTED_BY =
    /^(?:photo|video|image|reel)(?:\s+shared)?\s+by\s+.+?\s+on\s+[A-Za-z]+\s+\d{1,2},\s+\d{4}(?:\s+tagging\s+[^.]*)?\.\s*/i;
  const GUESS =
    /\bmay\s+be\s+(?:an?\s+)?(?:image|graphic|illustration|photo|picture|screenshot|meme|cartoon|poster|flyer)\b/i;
  const SAYS = /\btext\s+that\s+says\s+["'‘“](.+)["'’”]\.?\s*$/is;

  /**
   * A picture's alt text without what a social site added on its own: the words it read in the
   * picture, if it says any, and nothing else of its description.
   * @param {string} alt
   * @returns {string}
   */
  function altTextOf(alt) {
    const text = alt.trim().replace(POSTED_BY, "");
    if (!GUESS.test(text)) return text;
    return text.match(SAYS)?.[1].trim() ?? "";
  }

  /**
   * @param {Box} selection
   * @param {Document} doc
   * @returns {TextPiece[]}
   */
  function collectImageAltText(selection, doc) {
    return Array.from(/** @type {NodeListOf<HTMLImageElement>} */ (doc.querySelectorAll("img[alt]")))
      .map((image) => ({ image, rect: image.getBoundingClientRect() }))
      .filter(({ image, rect }) => overlaps(rect, selection) && isUncovered(image, rect, selection, doc))
      .map(({ image, rect }) => ({ text: altTextOf(image.alt), top: rect.top, left: rect.left }))
      .filter((piece) => piece.text);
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
   * Pieces in a document and, recursively, in its same-site frames.
   * Positions are converted to the outer document's viewport.
   *
   * @param {Box} selection viewport-relative to `doc`
   * @param {Document} doc
   * @param {(selection: Box, doc: Document) => TextPiece[]} collect text nodes or alt text
   * @param {number} depth guards against deeply nested frames
   * @returns {TextPiece[]}
   */
  function collectPieces(selection, doc, collect, depth = 0) {
    const pieces = collect(selection, doc);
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
      for (const piece of collectPieces(innerSelection, innerDoc, collect, depth + 1)) {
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
    return joinPiecesIntoLines(collectPieces(selection, doc, collectTextNodes));
  }

  /**
   * The alt text of pictures inside the rectangle. Kept apart from the visible text: on social sites
   * it's often the whole post caption, which isn't what was selected (see main.js).
   * @param {Box} selection
   * @param {Document} [doc]
   * @returns {string}
   */
  function altTextInBox(selection, doc = document) {
    return joinPiecesIntoLines(collectPieces(selection, doc, collectImageAltText));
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
   * The picture at a point, or null. Sites like Instagram lay an empty, see-through layer over each
   * picture (to block saving it), so a picture just beneath layers with no text of their own counts.
   * @param {number} x
   * @param {number} y
   * @param {Document} [doc]
   * @param {Element|null} [ignore] an element of our own to look past (the selection overlay)
   * @returns {Element|null}
   */
  function pictureAt(x, y, doc = document, ignore = null) {
    const view = doc.defaultView ?? window;
    const stack = doc.elementsFromPoint(x, y).filter((element) => element !== ignore);
    const [top] = stack;
    for (const element of stack) {
      if (isPicture(element, view)) return element;
      // Text, or a box that holds what's on top, is what's pointed at: no picture there.
      const text = element instanceof HTMLElement ? element.innerText : element.textContent;
      if (text?.trim() || (element !== top && element.contains(top))) return null;
    }
    return null;
  }

  /**
   * Share of the rectangle covered by pictures, frames, canvases, or video,
   * estimated by checking a grid of points.
   * @param {Box} selection
   * @param {Document} [doc]
   * @returns {number} 0 to 1
   */
  function pictureCoverage(selection, doc = document) {
    const width = selection.right - selection.left;
    const height = selection.bottom - selection.top;
    let hits = 0;
    for (let row = 0; row < COVERAGE_SAMPLES_PER_SIDE; row += 1) {
      for (let column = 0; column < COVERAGE_SAMPLES_PER_SIDE; column += 1) {
        const x = selection.left + ((column + 0.5) / COVERAGE_SAMPLES_PER_SIDE) * width;
        const y = selection.top + ((row + 0.5) / COVERAGE_SAMPLES_PER_SIDE) * height;
        if (pictureAt(x, y, doc)) hits += 1;
      }
    }
    return hits / COVERAGE_SAMPLES_PER_SIDE ** 2;
  }

  const api = { extractTextInBox, altTextInBox, altTextOf, pictureAt, pictureCoverage, joinPiecesIntoLines };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).textExtractor = api;
})(globalThis);
