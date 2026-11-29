const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");

/** Every script the extension ships (the package is manifest.json, src/ and vendor/). */
function scripts(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) return scripts(relative);
    return /\.(m?js|html)$/.test(entry.name) ? [relative] : [];
  });
}

// Code hosts, and any address of a script or compiled module. Data (OCR language packs, model weights) may be
// downloaded; code may not.
const REMOTE_CODE = [
  /https?:\/\/(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)\//,
  /https?:\/\/raw\.githubusercontent\.com\/mlc-ai\/binary-mlc-llm-libs\//,
  /https?:\/\/[^\s"'`]+\.(m?js|wasm)["'`]/,
];

// The Chrome Web Store rejects a Manifest V3 package that names remote code, even a library default the
// extension never uses (rejection "Blue Argon": Tesseract's CDN worker path).
test("the extension package names no remotely hosted code", () => {
  const found = ["src", "vendor"].flatMap(scripts).flatMap((file) => {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    return REMOTE_CODE.flatMap((pattern) => {
      const match = text.match(pattern);
      return match ? [`${file}: ${match[0]}`] : [];
    });
  });
  assert.deepEqual(found, []);
});
