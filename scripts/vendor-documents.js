/**
 * Copies the document helpers from node_modules into vendor/, so the extension
 * runs them with no network requests and no build step:
 *  - PDF.js (Apache-2.0): reads the text in syllabus PDFs on this computer
 *  - qrcode-generator (MIT): draws the QR code for sharing an event
 *
 * Run after installing or updating them:  npm run vendor
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const FILES = [
  ["pdfjs-dist/build/pdf.min.mjs", "pdf/pdf.min.mjs"],
  ["pdfjs-dist/build/pdf.worker.min.mjs", "pdf/pdf.worker.min.mjs"],
  ["pdfjs-dist/LICENSE", "pdf/LICENSE"],
  ["qrcode-generator/dist/qrcode.js", "qr/qrcode.js"],
];
// Source maps aren't shipped, so drop the comments that point to them (avoids DevTools warnings).
const SOURCE_MAP_COMMENT = /\n\/\/# sourceMappingURL=\S+\s*$/;

for (const [source, destination] of FILES) {
  const from = path.join(ROOT, "node_modules", source);
  const to = path.join(ROOT, "vendor", destination);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (to.endsWith(".mjs") || to.endsWith(".js")) {
    fs.writeFileSync(to, fs.readFileSync(from, "utf8").replace(SOURCE_MAP_COMMENT, "\n"));
  } else {
    fs.copyFileSync(from, to);
  }
  console.log(`vendor/${destination}`);
}

// qrcode-generator states its MIT license in the file header; keep a copy beside it.
fs.writeFileSync(
  path.join(ROOT, "vendor", "qr", "LICENSE"),
  "QR Code Generator for JavaScript\nCopyright (c) 2009 Kazuhiko Arase\nhttp://www.d-project.com/\n\n" +
    "Licensed under the MIT license: http://www.opensource.org/licenses/mit-license.php\n\n" +
    "The word 'QR Code' is registered trademark of DENSO WAVE INCORPORATED.\n"
);
console.log("vendor/qr/LICENSE");
