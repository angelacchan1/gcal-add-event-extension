const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

test("setup creates a stable public extension ID and only grants the configured server host", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gcal-auth-setup-"));
  try {
    fs.mkdirSync(path.join(root, "scripts"));
    fs.mkdirSync(path.join(root, "src/lib"), { recursive: true });
    fs.copyFileSync(
      path.join(__dirname, "../scripts/configure-google-auth.js"),
      path.join(root, "scripts/configure-google-auth.js")
    );
    fs.writeFileSync(path.join(root, "manifest.json"), JSON.stringify({ oauth2: { client_id: "" } }));
    const script = path.join(root, "scripts/configure-google-auth.js");
    const first = execFileSync(process.execPath, [script, "--init-key"], { encoding: "utf8" });
    const second = execFileSync(process.execPath, [script, "--init-key"], { encoding: "utf8" });
    assert.equal(first, second);
    assert.match(first, /Extension ID: [a-p]{32}/);
    execFileSync(process.execPath, [
      script,
      "--client-id",
      "test.apps.googleusercontent.com",
      "--server",
      "https://auth.example",
    ]);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
    assert.equal(manifest.oauth2.client_id, "test.apps.googleusercontent.com");
    assert.deepEqual(manifest.host_permissions, ["https://auth.example/*"]);
    assert.throws(() =>
      execFileSync(
        process.execPath,
        [script, "--client-id", "test.apps.googleusercontent.com", "--server", "http://auth.example"],
        { stdio: "pipe" }
      )
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
