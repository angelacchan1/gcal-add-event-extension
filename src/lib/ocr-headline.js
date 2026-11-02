/**
 * A flyer's headline: its biggest words. OCR reads a poster top to bottom, so the first line is
 * often small print ("Co-Sponsored by", the club's name) rather than the event's name, which is
 * nearly always the largest text. Used by the OCR page (src/offscreen/ocr.js) with the line sizes
 * Tesseract reports.
 */
(function (global) {
  "use strict";

  // Lines this close to the biggest one's height are part of the headline ("MID-" / "AUTUMN" / "FESTIVAL").
  const SAME_SIZE = 0.75;
  // The headline has to stand out from the typical line, or it's just a page of same-sized text.
  const STANDS_OUT = 1.4;
  const MIN_CONFIDENCE = 50;
  const MIN_LETTERS = 3;
  const MAX_LENGTH = 80;

  /** @typedef {{ text: string, height: number, confidence: number }} OcrLine */

  /** @param {string} text */
  const letterCount = (text) => text.replace(/[^\p{L}]/gu, "").length;
  /** @param {OcrLine} line */
  const isWorded = (line) => line.confidence >= MIN_CONFIDENCE && letterCount(line.text) >= MIN_LETTERS;

  /** @param {number[]} values */
  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  /** @param {OcrLine[]} lines */
  const tidy = (lines) =>
    lines
      // Specks OCR reads at a line's edge ("GALA·") aren't part of the words.
      .map((line) => ({
        ...line,
        text: line.text
          .replace(/\s+/g, " ")
          .trim()
          .replace(/^[·•|~_]+|[·•|~_]+$/gu, "")
          .trim(),
      }))
      .filter((line) => line.height > 0 && line.text);

  /**
   * The run of biggest lines, joined into one, or "" when no line clearly stands out.
   * A line ending in a hyphen joins the next without a space ("MID-" + "AUTUMN" → "MID-AUTUMN").
   * @param {OcrLine[]} lines in reading order
   * @returns {string}
   */
  function headlineFromLines(lines) {
    const readable = tidy(lines);
    const worded = readable.filter(isWorded);
    if (worded.length < 2) return "";

    const tallest = Math.max(...worded.map((line) => line.height));
    // Compared with the rest of the text (a headline of several lines would make itself the typical size).
    const isBig = (line) => line.height >= tallest * SAME_SIZE && worded.includes(line);
    const rest = worded.filter((line) => !isBig(line));
    if (rest.length === 0 || tallest < median(rest.map((line) => line.height)) * STANDS_OUT) return "";

    // The tallest line and the same-sized lines right before and after it.
    const top = readable.findIndex((line) => line.height === tallest && worded.includes(line));
    let first = top;
    let last = top;
    while (first > 0 && isBig(readable[first - 1])) first -= 1;
    while (last + 1 < readable.length && isBig(readable[last + 1])) last += 1;

    const headline = readable
      .slice(first, last + 1)
      .map((line) => line.text)
      .reduce((joined, text) => (/\p{L}-$/u.test(joined) ? joined + text : `${joined} ${text}`));
    return headline.length <= MAX_LENGTH ? headline : "";
  }

  const api = { headlineFromLines };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).ocrHeadline = api;
})(globalThis);
