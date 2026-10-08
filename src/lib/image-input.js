/**
 * Turns an image someone pasted, dropped, or chose into a data URL that's
 * the right size for reading text (OCR): huge phone photos are shrunk,
 * small screenshots are enlarged so their text is legible.
 */
(function (global) {
  "use strict";

  const MAX_SIDE_PX = 2400;
  const MIN_WIDTH_PX = 1200;
  const MAX_UPSCALE = 2;
  const MAX_FILE_BYTES = 25 * 1024 * 1024;
  // Above this many pixels, JPEG keeps the data small enough to hand between pages.
  const PNG_PIXEL_LIMIT = 1_500_000;

  const IMAGE_NAME = /\.(?:png|jpe?g|gif|webp|bmp|avif|heic|heif|tiff?)$/i;
  const HEIC = /hei[cf]$/i;

  /**
   * An image by its type, or by its name when the computer left the type blank (Windows does for iPhone photos).
   * @param {{ type?: string, name?: string } | null | undefined} file
   */
  const isImageFile = (file) =>
    Boolean(file) && (/^image\//.test(file.type ?? "") || (!file.type && IMAGE_NAME.test(file.name ?? "")));

  /**
   * @param {DataTransferItemList|undefined} items
   * @returns {File|null}
   */
  function firstImageItem(items) {
    for (const item of Array.from(items ?? [])) {
      if (item.kind !== "file") continue;
      if (item.type.startsWith("image/")) return item.getAsFile();
      const file = item.type ? null : item.getAsFile();
      if (isImageFile(file)) return file;
    }
    return null;
  }

  /** @param {ClipboardEvent} event */
  const imageFromClipboard = (event) => firstImageItem(event.clipboardData?.items);

  /** @param {DataTransfer|null} transfer */
  const imageFromDrop = (transfer) => Array.from(transfer?.files ?? []).find(isImageFile) ?? null;

  /**
   * @param {Blob} file
   * @returns {Promise<string>} PNG or JPEG data URL
   * @throws {Error} with a message to show when the image can't be used
   */
  async function toDataUrl(file) {
    if (!isImageFile(file)) throw new Error("That isn't an image. Try a PNG, JPEG, or screenshot.");
    if (file.size > MAX_FILE_BYTES) throw new Error("That image is too large (over 25 MB). Try a smaller one.");

    let bitmap;
    try {
      bitmap = await createImageBitmap(file); // also turns phone photos the right way up
    } catch {
      throw new Error(
        HEIC.test(file.type) || HEIC.test(/** @type {File} */ (file).name ?? "")
          ? "Chrome can't open HEIC photos. Save it as JPEG or PNG (or take a screenshot of it) and try again."
          : "Chrome couldn't open that image. Try a PNG or JPEG."
      );
    }
    const grow = Math.max(1, Math.min(MAX_UPSCALE, MIN_WIDTH_PX / bitmap.width));
    const scale = Math.min(grow, MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.width * canvas.height > PNG_PIXEL_LIMIT
      ? canvas.toDataURL("image/jpeg", 0.92)
      : canvas.toDataURL("image/png");
  }

  const api = { imageFromClipboard, imageFromDrop, toDataUrl, isImageFile };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).imageInput = api;
})(globalThis);
