/**
 * The on-device AI (Settings → Reading events), in the hidden page with the OCR engine. WebLLM
 * (vendor/webllm/) runs the models on this computer's graphics chip with WebGPU. Each model downloads
 * once from Hugging Face, by itself unless the person turned it off; the text it reads never leaves the
 * computer.
 *
 * Models load on the first capture and unload after five minutes without one, so they only use memory
 * while someone is capturing events. Requests run one at a time; a capture never waits for a download.
 *
 * Messages (target "offscreen"):
 *   LOCAL_AI_STATUS    this computer's support, and which models are downloaded and loaded
 *   LOCAL_AI_DOWNLOAD  download and load a mode's models; progress goes out as LOCAL_AI_DOWNLOAD_PROGRESS
 *   LOCAL_AI_AUTO_DOWNLOAD  the same, by itself, when localAiModels.autoDownload says this computer suits it
 *   LOCAL_AI_STOP      stop a download (the person chose Off) and delete its unfinished files
 *   LOCAL_AI_REMOVE    delete downloaded models
 *   LOCAL_AI_EXTRACT   read text with downloaded models; progress goes out as LOCAL_AI_PROGRESS
 *   LOCAL_AI_CANCEL    stop reading for a capture whose person chose Skip
 */
(function () {
  "use strict";
  const SnapCal = globalThis.SnapCal;
  const { localAiModels: models, localAiPrompt: prompt, localAiAnswer: answer } = SnapCal;

  const IDLE_UNLOAD_MS = 5 * 60_000;
  // A capture gives up on the AI after this long and shows the built-in reader's result instead.
  const EXTRACT_TIMEOUT_MS = 5 * 60_000;
  const config = models.appConfig((path) => chrome.runtime.getURL(path));

  /** @type {Promise<any>|null} the WebLLM module, imported on first use (6.5 MB) */
  let library = null;
  /** @type {any} */
  let engine = null;
  /** @type {string[]} */
  let loaded = [];
  /** @type {{ mode: string, phase: string, model: number, models: number, percent: number } | null} */
  let download = null;
  let activeJobs = 0;
  let idleTimer = null;
  /** @type {Promise<any>} */
  let queue = Promise.resolve();
  /** Set while a download is being stopped, so its end reads as stopped rather than failed. */
  let stopping = false;
  /** The capture being read now, and captures whose person chose Skip. */
  let reading = "";
  const skipped = new Set();

  // A path the type checker doesn't follow into the 6.5 MB bundle.
  const loadLibrary = () => (library ??= import(chrome.runtime.getURL("vendor/webllm/web-llm.js")));

  /** Runs one request after the ones before it. */
  function enqueue(work) {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  }

  /** Whether this computer can run the models: WebGPU with 16-bit shaders. */
  async function device() {
    const adapter = await globalThis.navigator.gpu?.requestAdapter().catch(() => null);
    if (!adapter)
      return { ok: false, reason: "Chrome can't use this computer's graphics chip (WebGPU), which the models need." };
    if (!adapter.features.has("shader-f16"))
      return { ok: false, reason: "This computer's graphics chip doesn't support the 16-bit math the models need." };
    return { ok: true, reason: "" };
  }

  /** @returns {Promise<string[]>} the models downloaded on this computer */
  async function downloadedModels() {
    const webllm = await loadLibrary();
    const ids = Object.keys(models.MODELS);
    const present = await Promise.all(ids.map((id) => webllm.hasModelInCache(id, config).catch(() => false)));
    return ids.filter((_, index) => present[index]);
  }

  /**
   * Loads exactly `ids`, downloading what's missing. Progress comes in stages, each 0–100%: downloading
   * a model (`model` of `models`), then getting the models ready on the graphics chip.
   * @param {string[]} ids
   * @param {(progress: { phase: "download"|"load", model: number, models: number, percent: number }) => void} [onProgress]
   */
  async function load(ids, onProgress) {
    if (engine && loaded.length === ids.length && ids.every((id) => loaded.includes(id))) return;
    const webllm = await loadLibrary();
    if (engine) await unload();
    let phase = "";
    let last = 0;
    let downloads = 0;
    engine = new webllm.MLCEngine({
      appConfig: config,
      // WebLLM reports "Start to fetch…" and "Fetching…" while downloading each model, then "Loading…" and
      // "Finish loading…" while getting it ready; each starts again at 0.
      initProgressCallback: (report) => {
        const stage = /^(Loading|Finish)/i.test(report.text) ? "load" : "download";
        if (stage === "download" && (phase !== "download" || report.progress < last)) downloads++;
        phase = stage;
        last = report.progress;
        onProgress?.({
          phase: stage,
          model: Math.min(Math.max(downloads, 1), ids.length),
          models: ids.length,
          percent: Math.round(Math.min(1, report.progress) * 100),
        });
      },
    });
    try {
      await engine.reload(ids.length === 1 ? ids[0] : ids);
      loaded = [...ids];
    } catch (error) {
      await unload();
      throw new Error(explain(error));
    }
  }

  /** Deletes a model's files, including what a stopped download leaves behind (its file list). */
  async function forget(id) {
    const webllm = await loadLibrary();
    await webllm.deleteModelAllInfoInCache(id, config).catch(() => {});
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) if (request.url.includes(`/mlc-ai/${id}/`)) await cache.delete(request);
    }
  }

  async function unload() {
    const current = engine;
    engine = null;
    loaded = [];
    await current?.unload().catch(() => {});
  }

  /** Something a person can act on, for WebLLM's common failures. */
  function explain(error) {
    const message = String(error?.message ?? error);
    if (/quota|storage/i.test(message)) return "There isn't enough free disk space for the on-device AI.";
    if (/device.*lost|out of memory|allocat|buffer size/i.test(message))
      return "This computer ran out of graphics memory loading the on-device AI. Close other tabs and apps, or choose Standard.";
    if (/fetch|network|Failed to fetch/i.test(message))
      return "The model couldn't be downloaded. Check the internet connection and try again.";
    if (/integrity/i.test(message))
      return "A downloaded model file didn't match its expected contents, so it wasn't used.";
    return `The on-device AI couldn't start: ${message}`;
  }

  function startJob() {
    clearTimeout(idleTimer);
    activeJobs++;
  }
  function endJob() {
    activeJobs--;
    if (activeJobs === 0) idleTimer = setTimeout(goIdle, IDLE_UNLOAD_MS);
  }
  async function goIdle() {
    if (activeJobs || download) return;
    await unload();
    // The page closes once the OCR engine is idle too (src/offscreen/ocr.js).
    if (!SnapCal.ocrActive?.()) chrome.runtime.sendMessage({ type: "OFFSCREEN_IDLE" }).catch(() => {});
  }

  const broadcast = (message) => chrome.runtime.sendMessage(message).catch(() => {});

  async function status() {
    return {
      device: await device(),
      downloaded: await downloadedModels(),
      loaded: [...loaded],
      download,
      ocrBusy: Boolean(SnapCal.ocrActive?.()),
    };
  }

  /**
   * Starts downloading a mode's models; LOCAL_AI_DOWNLOAD_PROGRESS reports how it goes, and on success
   * lists the models (`ids`). An automatic download then frees the graphics memory it loaded into, and
   * when this computer runs out of graphics memory, deletes the files and says so for good (`permanent`).
   * @param {string} mode
   * @param {{ auto?: boolean }} [options]
   */
  function startDownload(mode, { auto = false } = {}) {
    const ids = models.modelsFor(mode).map((model) => model.id);
    if (!ids.length) throw new Error("Choose Standard or Maximum accuracy first.");
    if (download) return;
    download = { mode, phase: "download", model: 1, models: ids.length, percent: 0 };
    startJob();
    let permanent = false;
    enqueue(async () => {
      const check = await device();
      if (!check.ok) {
        permanent = true;
        throw new Error(check.reason);
      }
      try {
        await load(ids, (progress) => {
          download = { mode, ...progress };
          broadcast({ type: "LOCAL_AI_DOWNLOAD_PROGRESS", ...download });
        });
      } catch (error) {
        if (auto && /graphics memory/.test(error.message)) {
          permanent = true;
          for (const id of ids) await forget(id);
        }
        throw error;
      }
      // Only the download itself is running: free the memory until the first capture.
      if (auto && activeJobs === 1) await unload();
    })
      .then(() => broadcast({ type: "LOCAL_AI_DOWNLOAD_PROGRESS", mode, ids, percent: 100, done: true }))
      .catch((error) =>
        broadcast(
          stopping
            ? { type: "LOCAL_AI_DOWNLOAD_PROGRESS", mode, stopped: true }
            : { type: "LOCAL_AI_DOWNLOAD_PROGRESS", mode, error: error.message, permanent }
        )
      )
      .finally(() => {
        download = null;
        stopping = false;
        endJob();
      });
  }

  /** Stops a download (unloading aborts it) and deletes the models it hadn't finished. */
  async function stopDownload() {
    if (!download) return;
    const ids = models.modelsFor(download.mode).map((model) => model.id);
    stopping = true;
    await unload();
    await queue;
    const finished = await downloadedModels();
    for (const id of ids.filter((id) => !finished.includes(id))) await forget(id);
  }

  /**
   * Downloads a mode's models by themselves, when this computer suits them (localAiModels.autoDownload).
   * @param {string} mode
   * @returns {Promise<{ started: boolean, reason: string, permanent?: boolean }>}
   */
  async function autoDownload(mode) {
    if (download) return { started: true, reason: "" };
    const nav = /** @type {any} */ (globalThis.navigator);
    const estimate = await nav.storage?.estimate?.().catch(() => null);
    const decision = models.autoDownload({
      mode,
      downloaded: await downloadedModels(),
      device: await device(),
      memoryGB: nav.deviceMemory,
      saveData: nav.connection?.saveData === true,
      freeBytes: estimate ? estimate.quota - estimate.usage : undefined,
    });
    if (decision.download) startDownload(mode, { auto: true });
    return { started: decision.download, reason: decision.reason, permanent: decision.permanent };
  }

  async function remove(ids) {
    await enqueue(async () => {
      if (ids.some((id) => loaded.includes(id))) await unload();
      for (const id of ids) await forget(id);
    });
  }

  /**
   * Reads text with each downloaded model of the mode, least trusted first. A model that fails or runs
   * out of time gives `{ error }`; the capture still has the built-in reader and any other model.
   * `notReady` means nothing is downloaded (yet) to read with.
   * @param {{ requestId: string, route?: object, text: string, input: object, mode: string }} message
   */
  async function extract({ requestId, route, text, input, mode }) {
    // Still downloading, or never downloaded: the capture uses the built-in reader without waiting.
    if (download) return { plans: [], notReady: true };
    const downloaded = await downloadedModels();
    const ids = models
      .modelsFor(mode)
      .map((model) => model.id)
      .filter((id) => downloaded.includes(id));
    if (!ids.length) return { plans: [], notReady: true };
    const progress = (stage, percent = 0) =>
      broadcast({ type: "LOCAL_AI_PROGRESS", requestId, route, stage, percent, models: ids.length });
    startJob();
    try {
      return await enqueue(async () => {
        if (skipped.delete(requestId)) return { plans: [] };
        reading = requestId;
        if (!loaded.length || ids.some((id) => !loaded.includes(id)))
          await load(ids, (loading) => progress("loading", loading.percent));
        const timer = setTimeout(() => engine?.interruptGenerate(), EXTRACT_TIMEOUT_MS);
        const started = Date.now();
        try {
          const plans = [];
          for (const [index, id] of ids.entries()) {
            if (skipped.has(requestId)) break;
            progress("reading", Math.round((index / ids.length) * 100));
            if (Date.now() - started > EXTRACT_TIMEOUT_MS) {
              plans.push({ model: id, error: "The on-device AI took too long." });
              continue;
            }
            try {
              await engine.resetChat(false, id);
              const reply = await engine.chat.completions.create({
                model: id,
                messages: [
                  { role: "system", content: prompt.instructions(input) },
                  { role: "user", content: text },
                ],
                temperature: 0,
                max_tokens: models.MAX_ANSWER_TOKENS,
                response_format: { type: "json_object", schema: JSON.stringify(prompt.SCHEMA) },
                // Qwen3 answers straight away instead of reasoning first: much faster, as accurate here.
                extra_body: { enable_thinking: false },
              });
              plans.push({ model: id, ...answer.readAnswer(reply.choices[0].message.content) });
            } catch (error) {
              plans.push({
                model: id,
                error: Date.now() - started > EXTRACT_TIMEOUT_MS ? "The on-device AI took too long." : error.message,
              });
            }
          }
          return { plans };
        } finally {
          clearTimeout(timer);
          reading = "";
          skipped.delete(requestId);
        }
      });
    } finally {
      endJob();
    }
  }

  // Captures (on web pages too) read and cancel; downloads and removals come from Settings through the
  // background worker, never from a web page's capture.
  const EXTENSION_ONLY = new Set([
    "LOCAL_AI_STATUS",
    "LOCAL_AI_DOWNLOAD",
    "LOCAL_AI_AUTO_DOWNLOAD",
    "LOCAL_AI_STOP",
    "LOCAL_AI_REMOVE",
  ]);
  const HANDLERS = {
    LOCAL_AI_STATUS: () => status(),
    LOCAL_AI_DOWNLOAD: async (message) => {
      startDownload(message.mode);
      return { download };
    },
    LOCAL_AI_AUTO_DOWNLOAD: (message) => autoDownload(message.mode),
    LOCAL_AI_STOP: async () => {
      await stopDownload();
      return {};
    },
    LOCAL_AI_REMOVE: async (message) => {
      const ids = (Array.isArray(message.ids) ? message.ids : []).filter((id) => Object.hasOwn(models.MODELS, id));
      await remove(ids);
      return {};
    },
    LOCAL_AI_EXTRACT: (message) => extract(message),
    LOCAL_AI_CANCEL: async (message) => {
      if (typeof message.requestId !== "string") return {};
      skipped.add(message.requestId);
      if (reading === message.requestId) await engine?.interruptGenerate();
      return {};
    },
  };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target !== "offscreen" || !Object.hasOwn(HANDLERS, message.type)) return false;
    if (sender.id !== chrome.runtime.id) return false;
    if (EXTENSION_ONLY.has(message.type) && !sender.url?.startsWith(chrome.runtime.getURL(""))) return false;
    HANDLERS[message.type](message)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error?.message ?? String(error) }));
    return true; // keep the channel open for the async response
  });

  SnapCal.localAi = { active: () => Boolean(engine) || activeJobs > 0 || Boolean(download) };
})();
