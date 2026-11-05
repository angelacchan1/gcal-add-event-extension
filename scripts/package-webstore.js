/**
 * Builds the Chrome Web Store upload: the versioned package with the manifest's "key" removed. The key pins the
 * unpacked extension's ID for local OAuth testing; the Web Store assigns its own ID and rejects a package with one.
 *
 * The Store ID needs its own "Chrome Extension" OAuth client. Pass it as WEBSTORE_CLIENT_ID to put it in the
 * uploaded manifest while the repo keeps the development client:
 *   WEBSTORE_CLIENT_ID=1234-abc.apps.googleusercontent.com npm run package:webstore
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const manifest = require("../manifest.json");

execFileSync("node", [path.join(__dirname, "version-package.js")], { stdio: "inherit" });
const root = path.resolve(__dirname, "..");
const source = path.join(root, "site/downloads", `gcal-add-event-extension-${manifest.version}.zip`);
const target = path.join(root, "site/downloads", `gcal-add-event-extension-${manifest.version}-webstore.zip`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), "gcal-webstore-"));
try {
  execFileSync("unzip", ["-q", source, "-d", work]);
  const file = path.join(work, "manifest.json");
  const stored = JSON.parse(fs.readFileSync(file, "utf8"));
  delete stored.key;
  const clientId = process.env.WEBSTORE_CLIENT_ID?.trim();
  if (clientId) {
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId))
      throw new Error("WEBSTORE_CLIENT_ID should look like 1234-abc.apps.googleusercontent.com");
    stored.oauth2 = { ...stored.oauth2, client_id: clientId };
  } else {
    console.warn("WEBSTORE_CLIENT_ID not set: the package keeps the development OAuth client.");
  }
  fs.writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`);
  fs.rmSync(target, { force: true });
  execFileSync("zip", ["-q", "-r", "-X", target, ".", "-x", "*.DS_Store"], { cwd: work });
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(`Chrome Web Store package (no manifest key): ${path.relative(root, target)}`);
