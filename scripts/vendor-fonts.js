/**
 * Copies the interface fonts (Geist and Geist Mono, SIL Open Font License) from
 * node_modules into vendor/fonts/ for the extension and site/assets/fonts/ for
 * the website, so no page ever downloads a font from the network.
 *
 * Only the Latin and Latin Extended files are copied (about 85 KB in all). Text
 * in other scripts falls back to the system font.
 *
 * Run after installing or updating the font packages:  npm run vendor
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const OUTPUT_DIRS = [path.join(ROOT, "vendor", "fonts"), path.join(ROOT, "site", "assets", "fonts")];

/** [source in node_modules, file name in each output folder] */
const FILES = [
  ["@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", "geist-latin.woff2"],
  ["@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2", "geist-latin-ext.woff2"],
  ["@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2", "geist-mono-latin.woff2"],
  ["@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2", "geist-mono-latin-ext.woff2"],
  ["@fontsource-variable/geist/LICENSE", "OFL.txt"],
];

/**
 * @param {string} source path inside node_modules
 * @param {string} outputDir
 * @param {string} name
 * @returns {number} bytes copied
 */
function copyFile(source, outputDir, name) {
  const from = path.join(ROOT, "node_modules", source);
  if (!fs.existsSync(from)) throw new Error(`Missing ${from}. Run "npm install" first.`);
  const to = path.join(outputDir, name);
  fs.copyFileSync(from, to);
  return fs.statSync(to).size;
}

function main() {
  for (const outputDir of OUTPUT_DIRS) {
    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.mkdirSync(outputDir, { recursive: true });
    let total = 0;
    for (const [source, name] of FILES) total += copyFile(source, outputDir, name);
    console.log(`Copied fonts to ${path.relative(ROOT, outputDir)} (${(total / 1024).toFixed(0)} KB).`);
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
