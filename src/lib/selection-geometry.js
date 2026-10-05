/**
 * Geometry for the screenshot selection: building, padding, moving, and
 * resizing the box, and choosing which page element "click to select" should
 * highlight. Pure logic (plain numbers in, plain numbers out), so it's unit tested.
 */
(function (global) {
  "use strict";

  /**
   * @typedef {{ left: number, top: number, right: number, bottom: number }} Box
   * @typedef {{ width: number, height: number }} Bounds the viewport
   * @typedef {"n"|"s"|"e"|"w"|"ne"|"nw"|"se"|"sw"} Handle
   */

  const MIN_BOX_SIZE = 8;
  // A good "click to select" target is one event: not most of the page, and not a whole article.
  const MAX_TARGET_SHARE_OF_VIEWPORT = 0.6;
  const MAX_TARGET_TEXT_LENGTH = 900;
  const MIN_MEDIA_AREA = 6000;

  const width = (box) => box.right - box.left;
  const height = (box) => box.bottom - box.top;
  const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

  /**
   * @param {{ x: number, y: number }} a
   * @param {{ x: number, y: number }} b
   * @returns {Box}
   */
  function boxFromPoints(a, b) {
    return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
  }

  /**
   * Keeps a box inside the viewport.
   * @param {Box} box
   * @param {Bounds} bounds
   * @returns {Box}
   */
  function clampBox(box, bounds) {
    return {
      left: clamp(box.left, 0, bounds.width),
      top: clamp(box.top, 0, bounds.height),
      right: clamp(box.right, 0, bounds.width),
      bottom: clamp(box.bottom, 0, bounds.height),
    };
  }

  /**
   * Grows a box by `padding` on every side, staying inside the viewport.
   * @param {Box} box
   * @param {number} padding
   * @param {Bounds} bounds
   * @returns {Box}
   */
  function padBox(box, padding, bounds) {
    return clampBox(
      { left: box.left - padding, top: box.top - padding, right: box.right + padding, bottom: box.bottom + padding },
      bounds
    );
  }

  /**
   * @param {Box} box
   * @param {number} [minSize]
   */
  const isTooSmall = (box, minSize = MIN_BOX_SIZE) => width(box) < minSize || height(box) < minSize;

  /**
   * Moves a box without letting any part leave the viewport.
   * @param {Box} box
   * @param {number} dx
   * @param {number} dy
   * @param {Bounds} bounds
   * @returns {Box}
   */
  function moveBox(box, dx, dy, bounds) {
    const shiftX = clamp(dx, -box.left, bounds.width - box.right);
    const shiftY = clamp(dy, -box.top, bounds.height - box.bottom);
    return { left: box.left + shiftX, top: box.top + shiftY, right: box.right + shiftX, bottom: box.bottom + shiftY };
  }

  /**
   * Drags one edge or corner. Edges stop at the viewport and can't cross the
   * opposite edge (the box keeps at least `minSize`).
   *
   * @param {Box} box
   * @param {Handle} handle
   * @param {number} dx
   * @param {number} dy
   * @param {Bounds} bounds
   * @param {number} [minSize]
   * @returns {Box}
   */
  function resizeBox(box, handle, dx, dy, bounds, minSize = MIN_BOX_SIZE * 3) {
    const next = { ...box };
    if (handle.includes("w")) next.left = clamp(box.left + dx, 0, box.right - minSize);
    if (handle.includes("e")) next.right = clamp(box.right + dx, box.left + minSize, bounds.width);
    if (handle.includes("n")) next.top = clamp(box.top + dy, 0, box.bottom - minSize);
    if (handle.includes("s")) next.bottom = clamp(box.bottom + dy, box.top + minSize, bounds.height);
    return next;
  }

  /**
   * Picks what "click to select" should highlight, from the element under
   * the pointer outward (index 0 is the innermost).
   *
   * Rules, in order:
   *  1. A picture under the pointer (a flyer) is the target itself.
   *  2. Otherwise, the smallest element whose text includes a date, grown
   *     outward while it still describes a single event, so the title and
   *     place come along with the date line.
   *  3. Nothing (the user can still drag a box).
   *
   * @param {Array<{ area: number, textLength: number, hasDate: boolean, isMedia: boolean, eventCount: number }>} candidates
   * @param {number} viewportArea
   * @returns {number} index of the chosen candidate, or -1
   */
  function chooseTarget(candidates, viewportArea) {
    const fits = (candidate) => candidate.area <= viewportArea * MAX_TARGET_SHARE_OF_VIEWPORT;
    const first = candidates[0];
    if (first?.isMedia && first.area >= MIN_MEDIA_AREA && fits(first)) return 0;

    const isSingleEvent = (candidate) =>
      fits(candidate) &&
      candidate.hasDate &&
      candidate.textLength <= MAX_TARGET_TEXT_LENGTH &&
      candidate.eventCount <= 1;

    let chosen = candidates.findIndex(isSingleEvent);
    if (chosen === -1) return -1;
    while (chosen + 1 < candidates.length && isSingleEvent(candidates[chosen + 1])) chosen += 1;
    return chosen;
  }

  const api = {
    MIN_BOX_SIZE,
    boxFromPoints,
    clampBox,
    padBox,
    isTooSmall,
    moveBox,
    resizeBox,
    chooseTarget,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).selectionGeometry = api;
})(globalThis);
