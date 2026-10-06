const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseArgs } = require("node:util");
const root = path.join(__dirname, "..");

function main() {
  const { values } = parseArgs({
    options: { "init-key": { type: "boolean" }, "client-id": { type: "string" }, server: { type: "string" } },
  });
  const file = path.join(root, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  if (values["init-key"]) {
    if (!manifest.key) {
      const { publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
      manifest.key = publicKey.export({ type: "spki", format: "der" }).toString("base64");
      fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    }
    const hash = crypto.createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32);
    console.log(`Extension ID: ${Array.from(hash, (c) => String.fromCharCode(97 + parseInt(c, 16))).join("")}`);
    console.log("Keep this public manifest key in the shared repository so every teammate uses the same extension ID.");
    return;
  }
  if (!values["client-id"] || !/^[-a-zA-Z0-9]+\.apps\.googleusercontent\.com$/.test(values["client-id"]))
    throw new Error("Provide --client-id with your Google Chrome Extension OAuth client ID.");
  if (!manifest.key) throw new Error("Run --init-key before creating the OAuth client.");
  const url = new URL(values.server);
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password)
    throw new Error("Provide --server with the HTTPS Worker origin only.");
  manifest.oauth2.client_id = values["client-id"];
  // The generated config contains only a public URL; admin roles stay on the server.
  fs.writeFileSync(
    path.join(root, "src/lib/auth-config.js"),
    `(function (global) {\n  "use strict";\n  const SERVER = ${JSON.stringify(url.origin)};\n  (global.SnapCal ??= {}).authConfig = { SERVER };\n})(globalThis);\n`
  );
  manifest.host_permissions = manifest.host_permissions ?? [];
  if (!manifest.host_permissions.includes(`${url.origin}/*`)) manifest.host_permissions.push(`${url.origin}/*`);
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    "Public sign-in configuration saved. Set the same GOOGLE_CLIENT_ID on the Worker and reload the extension."
  );
}
try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
