/**
 * The on-device AI models (Settings → Reading events), each pinned to exact files: the weights to a
 * Hugging Face revision (checked by WebLLM against the hashes below where it can), and the compiled code
 * to a commit, bundled in vendor/webllm/ by scripts/vendor-webllm.js.
 *
 * Standard reads with Qwen3 4B, checked by the built-in reader. Maximum accuracy adds Qwen3 8B, and the
 * three vote (src/lib/reader-vote.js). On 14 hard samples (event pages, a syllabus, slang, a scanned
 * flyer) the built-in reader alone got 70% of details right, Standard 91%, Maximum accuracy 98%.
 *
 * Off by default: it's slow. Choosing Standard or Maximum accuracy downloads its models by itself
 * (autoDownload below decides when).
 */
(function (global) {
  "use strict";

  /** github.com/mlc-ai/binary-mlc-llm-libs, where the compiled model code comes from. */
  const LIBRARY_COMMIT = "5b7251f3bdce957be2a7bf73a6f6c560d9874df4";

  // Both models share Qwen3's tokenizer.
  const TOKENIZER = {
    "tokenizer.json": "sha256-rrEzB6cazY/oGGHZStVKtonfdzMYgJ7tPL55S0SS2uQ=",
    "vocab.json": "sha256-yhDX6fs+0YV13R4neiV5wW0QjjLydDloSvoOELFECRA=",
    "merges.txt": "sha256-iDHk8aBERxNA98CoPXvXEwaluGfpX9hw900MUwipBNU=",
    "tokenizer_config.json": "sha256-WnMD/LGift5jE0osvWHVKCwkfKbXac5HRtT/oSSu3WM=",
  };

  const MODELS = {
    "Qwen3-4B-q4f16_1-MLC": {
      id: "Qwen3-4B-q4f16_1-MLC",
      name: "Qwen3 4B",
      revision: "a5c9fab855e3ccbdfed2e7e69683d75f30332161",
      library: "vendor/webllm/Qwen3-4B-q4f16_1_cs1k-webgpu.wasm",
      librarySha256: "2afc399ed01d8ae641beac0528567c8ce22e8c9c7203ba0827c44e13c62be99c",
      downloadBytes: 2.26e9,
      // Graphics memory while loaded, with room for 8,192 tokens of text.
      memoryMB: 4600,
      configSri: "sha256-lyasfbzZBHX4BFYEvghi7xtIN+QyxQBNoguKbjSDMNo=",
    },
    "Qwen3-8B-q4f16_1-MLC": {
      id: "Qwen3-8B-q4f16_1-MLC",
      name: "Qwen3 8B",
      revision: "b3d55c289eae58f77095f5b68c895eeea358ee09",
      library: "vendor/webllm/Qwen3-8B-q4f16_1_cs1k-webgpu.wasm",
      librarySha256: "3a8d51dc4315f056b6cffc1b8828b1a5e13d29fe096da3bf19096ac637985b81",
      downloadBytes: 4.61e9,
      memoryMB: 6900,
      configSri: "sha256-l7y+KOBlgNQQ9dXaHAQ+wP0+9RPD2FP8IkIN24mmYJg=",
    },
  };

  /** Which models read in each mode, least trusted first (the order reader-vote.js expects). */
  const MODES = {
    off: [],
    standard: ["Qwen3-4B-q4f16_1-MLC"],
    maximum: ["Qwen3-4B-q4f16_1-MLC", "Qwen3-8B-q4f16_1-MLC"],
  };

  // The extraction instructions take about 1,300 tokens and an answer up to 2,000; the rest is for the
  // text. Longer text is read by the built-in reader alone.
  const CONTEXT_WINDOW = 8192;
  const MAX_ANSWER_TOKENS = 2000;
  const MAX_TEXT_LENGTH = 12000;

  /** Settings → Reading events, in chrome.storage.local: { mode: "off"|"standard"|"maximum" }. Off by default. */
  const STORAGE_KEY = "localAi";
  const DEFAULT_MODE = "off";
  /** @param {unknown} raw */
  const sanitize = (raw) => {
    const mode = /** @type {any} */ (raw)?.mode;
    return { mode: typeof mode === "string" && Object.hasOwn(MODES, mode) ? mode : DEFAULT_MODE };
  };

  // Chrome reports at most 8 (GB) for any computer with that much or more; below it, a model that needs
  // about 5 GB of graphics memory would crowd out everything else.
  const MIN_MEMORY_GB = 8;

  /**
   * Whether to download a mode's missing models by themselves (after install, an update, or Chrome
   * starting), and if not, why. A `permanent` reason means this computer can't run them, so later
   * attempts stop; the others are tried again next time.
   * @param {{ mode: string, downloaded: string[], device: { ok: boolean, reason: string },
   *   memoryGB?: number, saveData?: boolean, freeBytes?: number }} facts
   * @returns {{ download: boolean, reason: string, permanent?: boolean }}
   */
  function autoDownload({ mode, downloaded, device, memoryGB, saveData, freeBytes }) {
    const missing = downloadSize(mode, downloaded);
    if (!missing) return { download: false, reason: "" };
    if (!device.ok) return { download: false, reason: device.reason, permanent: true };
    if (typeof memoryGB === "number" && memoryGB < MIN_MEMORY_GB)
      return {
        download: false,
        reason: `This computer has less than ${MIN_MEMORY_GB} GB of memory, too little for the on-device AI.`,
        permanent: true,
      };
    if (saveData) return { download: false, reason: "Chrome's data saver is on, so the download waits." };
    // Room for the files with some to spare, so a full disk never comes from this.
    if (typeof freeBytes === "number" && freeBytes < missing * 1.5)
      return { download: false, reason: "There isn't enough free disk space for the on-device AI." };
    return { download: true, reason: "" };
  }

  /** @param {string} mode */
  const modelsFor = (mode) => (Object.hasOwn(MODES, mode) ? MODES[mode] : []).map((id) => MODELS[id]);

  /** Bytes to download for a mode, counting only what isn't downloaded yet. */
  const downloadSize = (mode, downloaded = []) =>
    modelsFor(mode)
      .filter((model) => !downloaded.includes(model.id))
      .reduce((sum, model) => sum + model.downloadBytes, 0);

  /** Graphics memory needed with every model of a mode loaded at once. */
  const memoryNeeded = (mode) => modelsFor(mode).reduce((sum, model) => sum + model.memoryMB, 0);

  /**
   * WebLLM's configuration for these models.
   * @param {(path: string) => string} resolve turns a packaged file's path into its URL (chrome.runtime.getURL)
   */
  function appConfig(resolve) {
    return {
      cacheBackend: "cache",
      model_list: Object.values(MODELS).map((model) => ({
        model: `https://huggingface.co/mlc-ai/${model.id}/resolve/${model.revision}/`,
        model_id: model.id,
        model_lib: resolve(model.library),
        vram_required_MB: model.memoryMB,
        required_features: ["shader-f16"],
        overrides: { context_window_size: CONTEXT_WINDOW },
        integrity: { config: model.configSri, tokenizer: TOKENIZER, onFailure: "error" },
      })),
    };
  }

  const api = {
    LIBRARY_COMMIT,
    MODELS,
    MODES,
    CONTEXT_WINDOW,
    MAX_ANSWER_TOKENS,
    MAX_TEXT_LENGTH,
    STORAGE_KEY,
    DEFAULT_MODE,
    sanitize,
    autoDownload,
    modelsFor,
    downloadSize,
    memoryNeeded,
    appConfig,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).localAiModels = api;
})(globalThis);
