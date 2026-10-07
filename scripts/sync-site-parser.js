/**
 * Copies the extension's event parser into the website (site/assets/parser/), so the homepage's
 * live playground runs the real thing. The site is uploaded on its own, so it can't load src/.
 * tests/site-parser.test.js fails if a copy falls out of date.
 *
 * Run after changing the parser:  npm run site:parser
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
// Load order matters in the page: each file needs the ones above it.
const FILES = [
  "date-parser.js",
  "time-zones.js",
  "recurrence.js",
  "event-text.js",
  "event-parser.js",
  "categories.js",
  "calendar-url.js",
];
const OUTPUT = path.join(ROOT, "site", "assets", "parser");

if (require.main === module) {
  fs.mkdirSync(OUTPUT, { recursive: true });
  for (const file of FILES) {
    fs.copyFileSync(path.join(ROOT, "src", "lib", file), path.join(OUTPUT, file));
    console.log(`site/assets/parser/${file}`);
  }
}

module.exports = { FILES, OUTPUT };
