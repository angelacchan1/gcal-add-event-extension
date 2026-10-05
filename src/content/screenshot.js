/**
 * Turns a full-tab capture into a picture of just the selected box.
 */
(function (global) {
  "use strict";

  const PREVIEW_MAX_WIDTH_PX = 640;

  /** Waits for the browser to paint, so the overlay isn't in the capture. */
  const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  /**
   * @param {string} dataUrl
   * @returns {Promise<HTMLImageElement>}
   */
  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Couldn't load the screenshot."));
      image.src = dataUrl;
    });
  }

  /**
   * Crops a capture of the visible tab to a viewport-relative box.
   * Works in device pixels: the capture is devicePixelRatio times larger than CSS pixels.
   *
   * @param {string} captureDataUrl
   * @param {import("./text-extractor.js").Box} box
   * @returns {Promise<string>} PNG data URL of the selection, scaled down for preview
   */
  async function cropToBox(captureDataUrl, box) {
    const image = await loadImage(captureDataUrl);
    const scale = image.naturalWidth / window.innerWidth;

    const source = {
      x: Math.max(0, Math.round(box.left * scale)),
      y: Math.max(0, Math.round(box.top * scale)),
      width: Math.round((box.right - box.left) * scale),
      height: Math.round((box.bottom - box.top) * scale),
    };
    const outputScale = Math.min(1, PREVIEW_MAX_WIDTH_PX / source.width);

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(source.width * outputScale));
    canvas.height = Math.max(1, Math.round(source.height * outputScale));
    canvas
      .getContext("2d")
      .drawImage(image, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  /**
   * Captures the selected region of the page.
   * @param {import("./text-extractor.js").Box} box
   * @returns {Promise<string>} PNG data URL
   */
  async function captureRegion(box) {
    await nextPaint();
    const response = await chrome.runtime.sendMessage({ type: "CAPTURE_VISIBLE_TAB" });
    if (!response?.ok) throw new Error(response?.error ?? "Screenshot failed.");
    return cropToBox(response.dataUrl, box);
  }

  (global.SnapCal ??= {}).screenshot = { captureRegion };
})(globalThis);
