/**
 * Copies the OCR engine (Tesseract.js) from node_modules into vendor/tesseract/
 * so the extension can read text in images entirely on the user's computer,
 * with no network requests and no build step.
 *
 * Run after installing or updating the tesseract packages:  npm run vendor
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const OUTPUT_DIR = path.join(ROOT, "vendor", "tesseract");

/** [source in node_modules, destination in vendor/tesseract] */
const FILES = [
  ["tesseract.js/dist/tesseract.min.js", "tesseract.min.js"],
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  // One engine build is enough: every Chrome version this extension supports has WebAssembly SIMD.
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  // The compact English model ("best_int"): accurate and about 3 MB.
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "lang/eng.traineddata.gz"],
  ["tesseract.js/LICENSE.md", "licenses/tesseract.js-LICENSE.md"],
  ["tesseract.js/dist/tesseract.min.js.LICENSE.txt", "licenses/tesseract.min.js.LICENSE.txt"],
  ["tesseract.js/dist/worker.min.js.LICENSE.txt", "licenses/worker.min.js.LICENSE.txt"],
  ["tesseract.js-core/LICENSE", "licenses/tesseract.js-core-LICENSE"],
];

// Source maps aren't shipped, so drop the comments that point to them (avoids DevTools warnings).
const SOURCE_MAP_COMMENT = /\n\/\/# sourceMappingURL=\S+\s*$/;
// Tesseract's defaults load its worker, engine and models from a CDN. src/offscreen/ocr.js always passes the
// packaged copies instead, but the Chrome Web Store rejects a package that even names remote code, so the
// defaults point inside the extension too.
const CDN = /https:\/\/cdn\.jsdelivr\.net\/npm\//g;

function copyFile(source, destination) {
  const from = path.join(ROOT, "node_modules", source);
  const to = path.join(OUTPUT_DIR, destination);
  if (!fs.existsSync(from)) throw new Error(`Missing ${from}. Run "npm install" first.`);

  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (to.endsWith(".js"))
    fs.writeFileSync(to, fs.readFileSync(from, "utf8").replace(SOURCE_MAP_COMMENT, "\n").replace(CDN, "./"));
  else fs.copyFileSync(from, to);
  return fs.statSync(to).size;
}

function main() {
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  let total = 0;
  for (const [source, destination] of FILES) {
    const size = copyFile(source, destination);
    total += size;
    console.log(`  ${destination.padEnd(40)} ${(size / 1024).toFixed(0).padStart(6)} KB`);
  }
  console.log(`Copied OCR engine to vendor/tesseract (${(total / 1024 / 1024).toFixed(1)} MB).`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
