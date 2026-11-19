/**
 * Turns a full-tab capture into pictures of just the selected box: a small
 * one for the card's preview and a sharp one for reading text (OCR).
 */
(function (global) {
  "use strict";

  const PREVIEW_MAX_WIDTH_PX = 640;
  // OCR reads small text best when letters are a few dozen pixels tall,
  // so small selections are enlarged (up to 3×) and huge ones are capped.
  const OCR_MIN_WIDTH_PX = 1200;
  const OCR_MAX_WIDTH_PX = 2400;
  const OCR_MAX_UPSCALE = 3;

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
   * The box in the capture's pixels. The capture is devicePixelRatio times
   * larger than CSS pixels.
   * @param {HTMLImageElement} image
   * @param {Box} box
   */
  function sourceRect(image, box) {
    const scale = image.naturalWidth / window.innerWidth;
    const x = Math.max(0, Math.round(box.left * scale));
    const y = Math.max(0, Math.round(box.top * scale));
    return {
      x,
      y,
      width: Math.max(1, Math.min(image.naturalWidth - x, Math.round((box.right - box.left) * scale))),
      height: Math.max(1, Math.min(image.naturalHeight - y, Math.round((box.bottom - box.top) * scale))),
    };
  }

  /**
   * @param {HTMLImageElement} image
   * @param {{ x: number, y: number, width: number, height: number }} source
   * @param {number} outputScale
   * @returns {string} PNG data URL
   */
  function drawCrop(image, source, outputScale) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(source.width * outputScale));
    canvas.height = Math.max(1, Math.round(source.height * outputScale));
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  /**
   * Captures the selected region of the page.
   * @param {Box} box
   * @param {{ includeOcr?: boolean, forGemini?: boolean }} [options]
   * @returns {Promise<{ preview: string, ocr: string, image: string }>} PNG data URLs
   */
  async function captureRegion(box, { includeOcr = true, forGemini = false } = {}) {
    await nextPaint();
    const response = await chrome.runtime.sendMessage({ type: "CAPTURE_VISIBLE_TAB" });
    if (!response?.ok) throw new Error(response?.error ?? "Screenshot failed.");

    const image = await loadImage(response.dataUrl);
    const source = sourceRect(image, box);
    const ocrScale = Math.min(
      OCR_MAX_UPSCALE,
      OCR_MAX_WIDTH_PX / source.width,
      Math.max(1, OCR_MIN_WIDTH_PX / source.width)
    );
    return {
      preview: drawCrop(image, source, Math.min(1, PREVIEW_MAX_WIDTH_PX / source.width)),
      image: forGemini ? drawCrop(image, source, Math.min(1, 2400 / source.width)) : "",
      ocr: includeOcr ? drawCrop(image, source, ocrScale) : "",
    };
  }

  (global.SnapCal ??= {}).screenshot = { captureRegion };
})(globalThis);
