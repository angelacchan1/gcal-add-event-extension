const { test } = require("node:test");
const assert = require("node:assert/strict");
const models = require("../src/lib/local-ai-models.js");

const STANDARD = "Qwen3-4B-q4f16_1-MLC";
const LARGE = "Qwen3-8B-q4f16_1-MLC";
const capable = { mode: "standard", downloaded: [], device: { ok: true, reason: "" }, memoryGB: 8, freeBytes: 50e9 };

test("the on-device AI is Standard unless the person chose otherwise", () => {
  assert.deepEqual(models.sanitize(undefined), { mode: "standard" });
  assert.deepEqual(models.sanitize({ mode: "off" }), { mode: "off" });
  assert.deepEqual(models.sanitize({ mode: "maximum" }), { mode: "maximum" });
  assert.deepEqual(models.sanitize({ mode: "constructor" }), { mode: "standard" });
});

test("Maximum accuracy adds the larger model after Standard's, and only what's missing is downloaded", () => {
  assert.deepEqual(
    models.modelsFor("maximum").map((model) => model.id),
    [STANDARD, LARGE]
  );
  assert.equal(models.downloadSize("standard"), 2.26e9);
  assert.equal(models.downloadSize("maximum", [STANDARD]), 4.61e9);
  assert.equal(models.downloadSize("off"), 0);
});

test("a computer that can run it downloads by itself", () => {
  assert.deepEqual(models.autoDownload(capable), { download: true, reason: "" });
});

test("nothing downloads when it's already there", () => {
  assert.equal(models.autoDownload({ ...capable, downloaded: [STANDARD] }).download, false);
});

test("a computer without WebGPU or with too little memory never downloads it", () => {
  const noGpu = models.autoDownload({ ...capable, device: { ok: false, reason: "No WebGPU." } });
  assert.deepEqual(noGpu, { download: false, reason: "No WebGPU.", permanent: true });
  const small = models.autoDownload({ ...capable, memoryGB: 4 });
  assert.equal(small.download, false);
  assert.equal(small.permanent, true);
  assert.match(small.reason, /less than 8 GB/);
});

test("data saver and a nearly full disk only make it wait", () => {
  const saver = models.autoDownload({ ...capable, saveData: true });
  assert.equal(saver.download, false);
  assert.equal(saver.permanent, undefined);
  const full = models.autoDownload({ ...capable, freeBytes: 3e9 });
  assert.equal(full.download, false);
  assert.equal(full.permanent, undefined);
  assert.match(full.reason, /disk space/);
});

test("WebLLM gets each model pinned to a revision, with the bundled compiled code", () => {
  const config = models.appConfig((path) => `chrome-extension://id/${path}`);
  const record = config.model_list.find((model) => model.model_id === STANDARD);
  assert.match(record.model, /^https:\/\/huggingface\.co\/mlc-ai\/Qwen3-4B-q4f16_1-MLC\/resolve\/[0-9a-f]{40}\/$/);
  assert.equal(record.model_lib, "chrome-extension://id/vendor/webllm/Qwen3-4B-q4f16_1_cs1k-webgpu.wasm");
  assert.equal(record.integrity.onFailure, "error");
});
