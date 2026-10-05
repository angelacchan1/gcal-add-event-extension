/**
 * Gets the bundled fonts (src/ui/theme.js FONT_FACES) onto web pages without
 * any network request.
 *
 * Fonts declared inside a shadow root are ignored by Chrome, so the card and
 * selection tool need their fonts registered with the page's document. The
 * background reads the font files and sends them as base64; the content script
 * turns them back into bytes and adds them with the FontFace API. Font data
 * isn't fetched by the page, so the page can't block it and the extension
 * doesn't expose any files to websites.
 */
(function (global) {
  "use strict";

  // String.fromCharCode takes the bytes as arguments, so convert in slices.
  const BYTES_PER_SLICE = 0x8000;

  /**
   * @param {Uint8Array} bytes
   * @returns {string}
   */
  function bytesToBase64(bytes) {
    let binary = "";
    for (let start = 0; start < bytes.length; start += BYTES_PER_SLICE) {
      binary += String.fromCharCode(...bytes.subarray(start, start + BYTES_PER_SLICE));
    }
    return btoa(binary);
  }

  /**
   * @param {string} base64
   * @returns {Uint8Array<ArrayBuffer>}
   */
  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  /**
   * Background: reads every font file, ready to send to a content script.
   * @param {ReadonlyArray<{ family: string, file: string, unicodeRange: string }>} faces
   * @param {(file: string) => Promise<ArrayBuffer>} readFile
   * @returns {Promise<Array<{ family: string, unicodeRange: string, data: string }>>}
   */
  function readFonts(faces, readFile) {
    return Promise.all(
      faces.map(async ({ family, file, unicodeRange }) => ({
        family,
        unicodeRange,
        data: bytesToBase64(new Uint8Array(await readFile(file))),
      }))
    );
  }

  /** FontFace.family can come back quoted. */
  const unquote = (family) => family.replace(/^["']|["']$/g, "");

  /**
   * Whether a document already has a font family (from an earlier run).
   * @param {Document} doc
   * @param {string} family
   */
  function hasFamily(doc, family) {
    return Array.from(doc.fonts ?? []).some((face) => unquote(face.family) === family);
  }

  /**
   * Content script: registers fonts sent by the background with the page.
   * Faces are added once per page; later runs reuse them.
   * @param {Document} doc
   * @param {ReadonlyArray<{ family: string, unicodeRange: string, data: string }>} fonts
   * @param {string} weights e.g. "100 900"
   * @returns {number} how many faces were added
   */
  function addToDocument(doc, fonts, weights) {
    if (!Array.isArray(fonts) || typeof FontFace !== "function") return 0;
    const alreadyThere = new Set(fonts.map((font) => font.family).filter((family) => hasFamily(doc, family)));
    let added = 0;
    for (const { family, unicodeRange, data } of fonts) {
      if (alreadyThere.has(family) || typeof data !== "string") continue;
      const face = new FontFace(family, base64ToBytes(data), {
        weight: weights,
        style: "normal",
        unicodeRange,
        display: "swap",
      });
      doc.fonts.add(face);
      added += 1;
    }
    return added;
  }

  const api = { bytesToBase64, base64ToBytes, readFonts, hasFamily, addToDocument };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).fontFiles = api;
})(globalThis);
