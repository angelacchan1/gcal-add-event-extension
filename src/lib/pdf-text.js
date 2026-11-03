/**
 * Reads the text in a PDF (a syllabus) on this computer with the bundled PDF.js (vendor/pdf).
 * Text is rebuilt line by line from where each piece sits on the page, so table rows like
 * "Week 5 | Oct 14 | Midterm 1" stay together. Pages with no text (a scan) come back empty,
 * and the caller reads them with OCR instead.
 *
 * `linesFromItems` is pure and tested offline; `readPdf` needs a browser.
 */
(function (global) {
  "use strict";

  const MAX_PDF_BYTES = 20 * 1024 * 1024;
  const MAX_PAGES = 30;
  // Pieces whose baselines are this close (in PDF points) are on the same line.
  const SAME_LINE_POINTS = 3;
  // A horizontal gap this wide between pieces is a table column break.
  const COLUMN_GAP_POINTS = 18;

  /**
   * @typedef {{ str: string, transform: number[], width?: number, hasEOL?: boolean }} TextItem
   */

  /**
   * Groups PDF.js text items into lines, top to bottom, left to right.
   * @param {TextItem[]} items
   * @returns {string[]}
   */
  function linesFromItems(items) {
    const pieces = items
      .filter((item) => typeof item?.str === "string" && item.str.trim() && Array.isArray(item.transform))
      .map((item) => ({ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width ?? 0 }));
    // PDF y grows upward, so the top of the page has the largest y.
    pieces.sort((a, b) => b.y - a.y || a.x - b.x);
    /** @type {Array<Array<{ text: string, x: number, y: number, width: number }>>} */
    const rows = [];
    for (const piece of pieces) {
      const row = rows.find((candidate) => Math.abs(candidate[0].y - piece.y) <= SAME_LINE_POINTS);
      if (row) row.push(piece);
      else rows.push([piece]);
    }
    return rows
      .sort((a, b) => b[0].y - a[0].y)
      .map((row) => {
        row.sort((a, b) => a.x - b.x);
        let line = "";
        let end = null;
        for (const piece of row) {
          const gap = end === null ? 0 : piece.x - end;
          const separator =
            end === null ? "" : gap > COLUMN_GAP_POINTS ? " | " : gap > 1 || !/^\s/.test(piece.text) ? " " : "";
          line += separator + piece.text.trim();
          end = piece.x + piece.width;
        }
        return line.replace(/\s+/g, " ").trim();
      })
      .filter(Boolean);
  }

  /** Loads the bundled PDF.js once (an ES module, so it's imported on demand). */
  let pdfjsPromise = null;
  function loadPdfJs() {
    pdfjsPromise ??= import(chrome.runtime.getURL("vendor/pdf/pdf.min.mjs")).then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("vendor/pdf/pdf.worker.min.mjs");
      return pdfjs;
    });
    return pdfjsPromise;
  }

  /**
   * @param {Blob} file
   * @param {{ onScannedPage?: (canvasDataUrl: string, pageNumber: number) => Promise<string> }} [options]
   *   onScannedPage reads a page that has no text (OCR); without it, such pages are skipped
   * @returns {Promise<{ text: string, pages: number, scannedPages: number }>}
   */
  async function readPdf(file, { onScannedPage } = {}) {
    if (file.size > MAX_PDF_BYTES) throw new Error("That PDF is over 20 MB. Try a smaller file, or paste its text.");
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
    let pdf;
    try {
      pdf = await task.promise;
    } catch (error) {
      await task.destroy().catch(() => {});
      throw new Error(
        /password/i.test(String(error?.message))
          ? "That PDF is password-protected. Open it, copy the text, and paste it instead."
          : "Couldn't read that PDF. Try another file, or paste its text."
      );
    }
    try {
      if (pdf.numPages > MAX_PAGES)
        throw new Error(
          `This PDF has ${pdf.numPages} pages. Split it into files of at most ${MAX_PAGES} pages so no events are missed.`
        );
      const pages = pdf.numPages;
      const lines = [];
      let scannedPages = 0;
      for (let number = 1; number <= pages; number += 1) {
        const page = await pdf.getPage(number);
        const content = await page.getTextContent();
        const pageLines = linesFromItems(/** @type {TextItem[]} */ (content.items));
        if (pageLines.length === 0 && onScannedPage) {
          scannedPages += 1;
          const viewport = page.getViewport({ scale: 2 });
          const canvas = Object.assign(document.createElement("canvas"), {
            width: Math.ceil(viewport.width),
            height: Math.ceil(viewport.height),
          });
          await page.render({ canvasContext: canvas.getContext("2d"), viewport, canvas }).promise;
          lines.push(await onScannedPage(canvas.toDataURL("image/png"), number));
        } else {
          lines.push(...pageLines);
        }
        page.cleanup();
      }
      return { text: lines.join("\n"), pages, scannedPages };
    } finally {
      // Release the worker even when a page read, render, or OCR callback fails.
      await task.destroy();
    }
  }

  const api = { linesFromItems, readPdf, MAX_PAGES };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).pdfText = api;
})(globalThis);
