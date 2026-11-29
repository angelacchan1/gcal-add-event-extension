/**
 * Copies the on-device AI engine (WebLLM) from node_modules into vendor/webllm/, and downloads the
 * compiled code for each on-device model, so the extension runs them with no code loaded from the
 * internet (Chrome extensions may not). The models' weights are data, downloaded from Hugging Face
 * only when someone turns on-device AI on in Settings (src/lib/local-ai-models.js).
 *
 * Run after installing or updating @mlc-ai/web-llm:  npm run vendor
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { MODELS, LIBRARY_COMMIT } = require("../src/lib/local-ai-models.js");

const ROOT = path.join(__dirname, "..");
const OUTPUT_DIR = path.join(ROOT, "vendor", "webllm");
const LIBRARY_BASE = `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/${LIBRARY_COMMIT}/web-llm-models/v0_2_87/base/`;

// Source maps aren't shipped, so drop the comment that points to one (avoids DevTools warnings).
const SOURCE_MAP_COMMENT = /\n\/\/# sourceMappingURL=\S+\s*$/;
// WebLLM's built-in model list loads each model's compiled code from GitHub. src/offscreen/local-ai.js always
// passes the packaged copies instead, but the Chrome Web Store rejects a package that even names remote code, so
// the built-in list points inside the extension too.
const REMOTE_LIBRARIES = /"https:\/\/raw\.githubusercontent\.com\/mlc-ai\/binary-mlc-llm-libs\/main\/web-llm-models\/"/;

const NOTICE = `On-device AI (Settings → On-device AI)

web-llm.js        @mlc-ai/web-llm ${require("@mlc-ai/web-llm/package.json").version}, Apache-2.0 (LICENSE).
*.wasm            Compiled model code from github.com/mlc-ai/binary-mlc-llm-libs at ${LIBRARY_COMMIT},
                  built by the MLC project with MLC-LLM and Apache TVM (both Apache-2.0). That repository
                  has no license file of its own: confirm its terms before publishing.
Model weights     Not bundled. Downloaded from huggingface.co/mlc-ai at a pinned revision when turned on.
                  Qwen3 is released by the Qwen team under Apache-2.0.

Regenerate with: npm run vendor
`;

function copyEngine() {
  const from = path.join(ROOT, "node_modules", "@mlc-ai", "web-llm");
  if (!fs.existsSync(from)) throw new Error(`Missing ${from}. Run "npm install" first.`);
  const source = fs
    .readFileSync(path.join(from, "lib", "index.js"), "utf8")
    .replace(SOURCE_MAP_COMMENT, "\n")
    .replace(REMOTE_LIBRARIES, '"./"');
  fs.writeFileSync(path.join(OUTPUT_DIR, "web-llm.js"), source);
  fs.copyFileSync(path.join(from, "LICENSE"), path.join(OUTPUT_DIR, "LICENSE"));
  return Buffer.byteLength(source);
}

/** Downloads one model's compiled code and checks it is exactly the pinned file. */
async function downloadLibrary(model) {
  const name = path.basename(model.library);
  const response = await fetch(LIBRARY_BASE + name);
  if (!response.ok) throw new Error(`Couldn't download ${name}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const hash = crypto.createHash("sha256").update(data).digest("hex");
  if (hash !== model.librarySha256) throw new Error(`${name} doesn't match its pinned SHA-256 (got ${hash}).`);
  fs.writeFileSync(path.join(OUTPUT_DIR, name), data);
  return data.length;
}

async function main() {
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  let total = copyEngine();
  console.log(`  ${"web-llm.js".padEnd(40)} ${(total / 1024).toFixed(0).padStart(6)} KB`);
  for (const model of Object.values(MODELS)) {
    const size = await downloadLibrary(model);
    total += size;
    console.log(`  ${path.basename(model.library).padEnd(40)} ${(size / 1024).toFixed(0).padStart(6)} KB`);
  }
  fs.writeFileSync(path.join(OUTPUT_DIR, "NOTICE.txt"), NOTICE);
  console.log(`Copied the on-device AI engine to vendor/webllm (${(total / 1024 / 1024).toFixed(1)} MB).`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
