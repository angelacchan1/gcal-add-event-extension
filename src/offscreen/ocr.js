/**
 * Offscreen document that reads text in screenshot images (OCR) with the
 * bundled Tesseract.js. Runs entirely on this computer: images are never
 * uploaded, and nothing is saved.
 *
 * The engine starts on the first request and shuts down after five minutes
 * without requests, so it only uses memory while someone is snapping events.
 */
(function () {
  "use strict";
  const SnapCal = globalThis.SnapCal;

  const VENDOR_URL = chrome.runtime.getURL("vendor/tesseract/");
  const IDLE_SHUTDOWN_MS = 5 * 60_000;

  let workerPromise = null;
  let activeJobs = 0;
  let idleTimer = null;
  let workerLanguage = "eng";
  /** @type {Promise<any>} */
  let recognitionQueue = Promise.resolve();

  async function startWorker(language) {
    if (language !== "eng") await SnapCal.ocrLanguages.seedCache(language);
    const worker = await Tesseract.createWorker(language, Tesseract.OEM.LSTM_ONLY, {
      workerPath: `${VENDOR_URL}worker.min.js`,
      corePath: `${VENDOR_URL}tesseract-core-simd-lstm.wasm.js`,
      langPath: `${VENDOR_URL}lang`,
      workerBlobURL: false,
      gzip: true,
      cacheMethod: language === "eng" ? "none" : "readOnly",
      cachePath: SnapCal.ocrLanguages.TESSERACT_CACHE,
    });
    // Find the text's layout on the page, as Tesseract itself does. Tesseract.js reads every image as
    // one block of text by default, which skips text much bigger than the rest: a flyer's headline.
    await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.AUTO });
    return worker;
  }

  async function getWorker(language) {
    if (workerLanguage !== language) {
      await (await workerPromise?.catch(() => null))?.terminate();
      workerPromise = null;
      workerLanguage = language;
    }
    workerPromise ??= startWorker(language).catch((error) => {
      workerPromise = null; // let the next request try again
      throw error;
    });
    return workerPromise;
  }

  async function shutDown() {
    const pending = workerPromise;
    workerPromise = null;
    const worker = await pending?.catch(() => null);
    await worker?.terminate();
    // The page closes once the on-device AI is idle too (src/offscreen/local-ai.js).
    if (!SnapCal.localAi?.active()) chrome.runtime.sendMessage({ type: "OFFSCREEN_IDLE" }).catch(() => {});
  }

  /**
   * Each line Tesseract found, with its height, for picking out a flyer's headline.
   * @param {any} data Tesseract's result, read with blocks
   */
  const linesOf = (data) =>
    (data.blocks ?? []).flatMap((block) =>
      (block.paragraphs ?? []).flatMap((paragraph) =>
        (paragraph.lines ?? []).map((line) => ({
          text: String(line.text ?? ""),
          height: (line.bbox?.y1 ?? 0) - (line.bbox?.y0 ?? 0),
          confidence: line.confidence ?? 0,
        }))
      )
    );

  /**
   * @param {string} imageDataUrl
   * @returns {Promise<{ text: string, confidence: number, headline: string }>}
   */
  async function recognize(imageDataUrl, language) {
    clearTimeout(idleTimer);
    activeJobs += 1;
    try {
      const worker = await getWorker(language);
      const { data } = await worker.recognize(imageDataUrl, {}, { text: true, blocks: true });
      return {
        text: data.text ?? "",
        confidence: data.confidence ?? 0,
        headline: SnapCal.ocrHeadline.headlineFromLines(linesOf(data)),
      };
    } finally {
      activeJobs -= 1;
      if (activeJobs === 0) idleTimer = setTimeout(shutDown, IDLE_SHUTDOWN_MS);
    }
  }

  SnapCal.ocrActive = () => Boolean(workerPromise) || activeJobs > 0;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.target === "offscreen" && message.type === "OCR_RELEASE") {
      // A language was removed in Settings: the next read starts a fresh engine.
      clearTimeout(idleTimer);
      shutDown().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (message?.target !== "offscreen" || message.type !== "OCR_RECOGNIZE") return false;

    clearTimeout(idleTimer);
    const work = recognitionQueue.then(() =>
      recognize(message.dataUrl, ["eng", "spa", "fra", "deu"].includes(message.language) ? message.language : "eng")
    );
    recognitionQueue = work.catch(() => {});
    work
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error?.message ?? String(error) }));
    return true; // keep the channel open for the async response
  });
})();
