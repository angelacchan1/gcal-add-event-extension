const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../src/background.js"), "utf8");

// The on-device AI's part of the background worker: its settings and state, the automatic download, and
// the messages from captures, Settings, and the hidden page.
const helpers = source.slice(
  source.indexOf("const localAiSettings = async () => {"),
  source.indexOf("// ---------- Messages from the content script ----------")
);
const handlers = source.slice(source.indexOf("  LOCAL_AI_MODE:"), source.indexOf("  OPEN_DASHBOARD:"));
const OFFSCREEN = "chrome-extension://id/src/offscreen/ocr.html";
const SETTINGS = { id: "id", url: "chrome-extension://id/src/settings/settings.html" };
const HIDDEN_PAGE = { id: "id", url: OFFSCREEN };
const STANDARD = "Qwen3-4B-q4f16_1-MLC";
// Objects made inside the sandbox, compared by their contents.
const plain = (value) => JSON.parse(JSON.stringify(value));

/**
 * @param {{ stored?: object, auto?: object, status?: object }} [options] what's saved, and what the hidden
 *   page answers about an automatic download and its status
 */
function setup({ stored = {}, auto = { started: true, reason: "" }, status = {} } = {}) {
  const data = structuredClone(stored);
  const asked = [];
  const context = {
    SnapCal: { localAiModels: require("../src/lib/local-ai-models.js") },
    OFFSCREEN_PATH: "src/offscreen/ocr.html",
    chrome: {
      runtime: { getURL: (path) => `chrome-extension://id/${path}`, sendMessage: async () => null },
      storage: {
        local: {
          get: async (key) => ({ [key]: structuredClone(data[key]) }),
          set: async (values) => Object.assign(data, structuredClone(values)),
        },
      },
    },
    askOffscreen: async (message) => {
      asked.push(message);
      if (message.type === "LOCAL_AI_AUTO_DOWNLOAD") return { ok: true, ...auto };
      if (message.type === "LOCAL_AI_STATUS")
        return { ok: true, device: { ok: true, reason: "" }, downloaded: [], download: null, ...status };
      return { ok: true };
    },
    offscreenOpen: async () => true,
    ensureOffscreenDocument: async () => {},
    closeOffscreenDocument: async () => {},
    extractionInput: async () => ({ mode: "extract", today: "2026-11-19" }),
    isExtensionPage: (sender) => sender.url.startsWith("chrome-extension://id/"),
  };
  vm.createContext(context);
  vm.runInContext(helpers, context);
  vm.runInContext(`globalThis.handlers = ({${handlers}});`, context);
  const types = () => asked.map((message) => message.type);
  return { context, handlers: context.handlers, data, asked, types };
}

const CHOSE_STANDARD = { localAi: { mode: "standard" } };

test("it's off after install, so nothing downloads until Standard is chosen", async () => {
  const fresh = setup();
  await fresh.context.autoDownloadLocalAi();
  assert.deepEqual(fresh.asked, []);
  const { context, asked } = setup({ stored: CHOSE_STANDARD });
  await context.autoDownloadLocalAi();
  assert.deepEqual(plain(asked), [{ type: "LOCAL_AI_AUTO_DOWNLOAD", mode: "standard" }]);
});

test("nothing downloads by itself once the person chose Off", async () => {
  const { context, asked } = setup({ stored: { localAi: { mode: "off" } } });
  await context.autoDownloadLocalAi();
  assert.deepEqual(asked, []);
});

test("a computer that can't run it is remembered, and isn't asked again", async () => {
  const auto = { started: false, reason: "No WebGPU here.", permanent: true };
  const { context, data, asked } = setup({ auto, stored: CHOSE_STANDARD });
  await context.autoDownloadLocalAi();
  assert.equal(data.localAiState.blocked, "No WebGPU here.");
  await context.autoDownloadLocalAi();
  assert.equal(asked.length, 1);
});

test("captures use the built-in reader alone until a model has downloaded", async () => {
  const { handlers } = setup({ stored: CHOSE_STANDARD });
  assert.deepEqual(plain(await handlers.LOCAL_AI_PREPARE({}, { tab: { id: 4 } })), { mode: "off" });
  // Only the hidden page can say a download finished.
  await handlers.LOCAL_AI_DOWNLOAD_PROGRESS({ done: true, ids: [STANDARD] }, SETTINGS);
  assert.equal((await handlers.LOCAL_AI_PREPARE({}, { tab: { id: 4 } })).mode, "off");
  await handlers.LOCAL_AI_DOWNLOAD_PROGRESS({ done: true, ids: [STANDARD] }, HIDDEN_PAGE);
  const prepared = await handlers.LOCAL_AI_PREPARE({}, { tab: { id: 4 }, frameId: 2 });
  assert.equal(prepared.mode, "standard");
  assert.deepEqual(plain(prepared.route), { tabId: 4, frameId: 2 });
});

test("an automatic download that runs out of graphics memory stops later attempts", async () => {
  const { handlers, data } = setup();
  await handlers.LOCAL_AI_DOWNLOAD_PROGRESS({ error: "Out of graphics memory.", permanent: true }, HIDDEN_PAGE);
  assert.equal(data.localAiState.blocked, "Out of graphics memory.");
});

test("choosing Off in Settings stops a download", async () => {
  const { handlers, data, types } = setup();
  await handlers.LOCAL_AI_SET_MODE({ mode: "off" }, SETTINGS);
  assert.deepEqual(data.localAi, { mode: "off" });
  assert.deepEqual(types(), ["LOCAL_AI_STOP"]);
});

test("choosing a mode in Settings downloads what's missing straight away, even where it gave up before", async () => {
  const { handlers, data, asked } = setup({
    stored: { localAiState: { downloaded: [STANDARD], blocked: "Out of graphics memory." } },
    status: { downloaded: [STANDARD] },
  });
  await handlers.LOCAL_AI_SET_MODE({ mode: "maximum" }, SETTINGS);
  assert.equal(data.localAiState.blocked, "");
  assert.deepEqual(plain(asked.at(-1)), { type: "LOCAL_AI_DOWNLOAD", mode: "maximum" });
});

test("Settings is the only place to manage it", async () => {
  const { handlers } = setup();
  const page = { id: "id", url: "https://example.com/" };
  await assert.rejects(handlers.LOCAL_AI_SET_MODE({ mode: "off" }, page), /Settings/);
  await assert.rejects(handlers.LOCAL_AI_REMOVE({ ids: [STANDARD] }, page), /Settings/);
});
