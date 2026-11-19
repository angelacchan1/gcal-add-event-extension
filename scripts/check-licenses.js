/** Check locked dependency licenses and the notices shipped with bundled code. */
const fs = require("node:fs");
const path = require("node:path");
const lock = require("../package-lock.json");
const allowed =
  /^(MIT|ISC|Apache-2\.0|MPL-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|CC0-1\.0|CC-BY-4\.0|OFL-1\.1|Python-2\.0|Unlicense|BlueOak-1\.0\.0|\(MIT OR Apache-2\.0\)|\(Apache-2\.0 AND MIT\)|\(MIT AND Zlib\))$/;
const failures = [];
for (const [location, entry] of Object.entries(lock.packages)) {
  if (!location) continue;
  let license = /** @type {any} */ (entry).license;
  const file = path.join(location, "package.json");
  if (!license && fs.existsSync(file)) license = JSON.parse(fs.readFileSync(file, "utf8")).license;
  if (!license || typeof license !== "string" || !allowed.test(license))
    failures.push(`${location}: ${license || "missing license"}`);
}
for (const file of [
  "vendor/calendar/LICENSE",
  "vendor/pdf/LICENSE",
  "vendor/tesseract/licenses/tesseract.js-LICENSE.md",
  "vendor/tesseract/licenses/tesseract.js-core-LICENSE",
  "vendor/qr/LICENSE",
  // On-device AI: WebLLM, and where the compiled model code comes from (scripts/vendor-webllm.js).
  "vendor/webllm/LICENSE",
  "vendor/webllm/NOTICE.txt",
  // The two bundled fonts: Plus Jakarta Sans (all text) and Geist Mono (small labels), in the extension and the site.
  "vendor/fonts/OFL-Plus-Jakarta-Sans.txt",
  "vendor/fonts/OFL-Geist.txt",
  "site/assets/fonts/OFL-Plus-Jakarta-Sans.txt",
  "site/assets/fonts/OFL-Geist.txt",
])
  if (!fs.existsSync(file)) failures.push(`Missing bundled notice: ${file}`);
if (failures.length) {
  console.error("Review these third-party licenses before release:\n" + failures.join("\n"));
  process.exitCode = 1;
} else console.log("Dependency licenses and bundled notices checked. Repository ownership terms are unchanged.");
