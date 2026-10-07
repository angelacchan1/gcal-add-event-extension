/**
 * Copies the fonts (SIL Open Font License) from node_modules so no page ever
 * downloads a font from the network:
 *  - Geist and Geist Mono → vendor/fonts/ (the extension) and site/assets/fonts/ (the website)
 *  - Plus Jakarta Sans, the admin dashboard's headings → vendor/fonts/ only
 *  - Syne, the website's display face → site/assets/fonts/ only
 *
 * Only the Latin and Latin Extended files are copied. Text in other scripts
 * falls back to the system font.
 *
 * Run after installing or updating the font packages:  npm run vendor
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const EXTENSION_DIR = path.join(ROOT, "vendor", "fonts");
const SITE_DIR = path.join(ROOT, "site", "assets", "fonts");

/** @type {Array<[source: string, name: string, dirs: string[]]>} [source in node_modules, file name, folders] */
const FILES = [
  ...[400, 500, 600, 700].map(
    (weight) =>
      /** @type {[string, string, string[]]} */ ([
        `@fontsource/inter/files/inter-latin-${weight}-normal.woff2`,
        `inter-${weight}.woff2`,
        [EXTENSION_DIR],
      ])
  ),
  ["@fontsource/inter/LICENSE", "OFL-Inter.txt", [EXTENSION_DIR]],
  [
    "@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2",
    "instrument-serif.woff2",
    [EXTENSION_DIR],
  ],
  [
    "@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2",
    "instrument-serif-italic.woff2",
    [EXTENSION_DIR],
  ],
  ["@fontsource/instrument-serif/LICENSE", "OFL-Instrument-Serif.txt", [EXTENSION_DIR]],
  ["@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", "geist-latin.woff2", [EXTENSION_DIR, SITE_DIR]],
  [
    "@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2",
    "geist-latin-ext.woff2",
    [EXTENSION_DIR, SITE_DIR],
  ],
  [
    "@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2",
    "geist-mono-latin.woff2",
    [EXTENSION_DIR, SITE_DIR],
  ],
  [
    "@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2",
    "geist-mono-latin-ext.woff2",
    [EXTENSION_DIR, SITE_DIR],
  ],
  ["@fontsource-variable/geist/LICENSE", "OFL-Geist.txt", [EXTENSION_DIR, SITE_DIR]],
  [
    "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
    "plus-jakarta-sans-latin.woff2",
    [EXTENSION_DIR],
  ],
  [
    "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-wght-normal.woff2",
    "plus-jakarta-sans-latin-ext.woff2",
    [EXTENSION_DIR],
  ],
  ["@fontsource-variable/plus-jakarta-sans/LICENSE", "OFL-Plus-Jakarta-Sans.txt", [EXTENSION_DIR]],
  ["@fontsource-variable/syne/files/syne-latin-wght-normal.woff2", "syne-latin.woff2", [SITE_DIR]],
  ["@fontsource-variable/syne/files/syne-latin-ext-wght-normal.woff2", "syne-latin-ext.woff2", [SITE_DIR]],
  ["@fontsource-variable/syne/LICENSE", "OFL-Syne.txt", [SITE_DIR]],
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
  const totals = new Map([
    [EXTENSION_DIR, 0],
    [SITE_DIR, 0],
  ]);
  for (const dir of totals.keys()) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
  for (const [source, name, dirs] of FILES) {
    for (const dir of dirs) totals.set(dir, totals.get(dir) + copyFile(source, dir, name));
  }
  for (const [dir, total] of totals) {
    console.log(`Copied fonts to ${path.relative(ROOT, dir)} (${(total / 1024).toFixed(0)} KB).`);
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
