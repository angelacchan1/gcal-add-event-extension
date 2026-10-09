/** Encrypted D1 export with an isolated restore drill. Requires Node 22+. */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { randomBytes, createCipheriv, createDecipheriv, createHash } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { DatabaseSync } = require("node:sqlite");
const assert = require("node:assert/strict");
function encrypt(sql, key) {
  if (key.length !== 32) throw new Error("Backup key must be 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const bytes = Buffer.concat([cipher.update(gzipSync(Buffer.from(sql))), cipher.final()]);
  return Buffer.concat([Buffer.from("GCALBK01"), iv, cipher.getAuthTag(), bytes]);
}
function decrypt(bytes, key) {
  if (bytes.subarray(0, 8).toString() !== "GCALBK01") throw new Error("Not a GCal backup.");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(8, 20));
  cipher.setAuthTag(bytes.subarray(20, 36));
  return gunzipSync(Buffer.concat([cipher.update(bytes.subarray(36)), cipher.final()])).toString();
}
function restoreSummary(sql) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((table) => String(table.name));
    for (const name of ["installs", "daily", "account_events"])
      assert.ok(tables.includes(name), `Missing ${name} table`);
    const counts = Object.fromEntries(
      tables.map((name) => [name, db.prepare(`SELECT count(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n])
    );
    const schema = db.prepare("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name").all();
    return {
      counts,
      schemaHash: createHash("sha256").update(JSON.stringify(schema)).digest("hex"),
      sqlHash: createHash("sha256").update(sql).digest("hex"),
    };
  } finally {
    db.close();
  }
}
function verifyBackup(sql, encrypted, key) {
  const restored = decrypt(encrypted, key);
  assert.equal(restored, sql);
  const before = restoreSummary(sql);
  assert.deepEqual(restoreSummary(restored), before);
  return before;
}
function main() {
  const directory = path.resolve("backups");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const keyFile = process.env.GCAL_BACKUP_KEY_FILE;
  if (!keyFile)
    throw new Error(
      "Set GCAL_BACKUP_KEY_FILE to a private file containing a 64-character hex key. See OPERATIONS.md. Never commit this key."
    );
  const hex = fs.readFileSync(keyFile, "utf8").trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("Invalid backup key file.");
  const key = Buffer.from(hex, "hex");
  if (process.argv[2] === "verify") {
    const bytes = fs.readFileSync(process.argv[3]);
    console.log(JSON.stringify({ restored: true, ...restoreSummary(decrypt(bytes, key)) }, null, 2));
    return;
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "gcal-backup-"));
  try {
    const output = path.join(temp, "database.sql");
    execFileSync(
      "npx",
      ["--yes", "wrangler@4.149.0", "d1", "export", "gcal-add-event-usage", "--remote", "--output", output],
      { cwd: path.resolve("server"), stdio: "inherit" }
    );
    fs.chmodSync(output, 0o600);
    const sql = fs.readFileSync(output, "utf8");
    const encrypted = encrypt(sql, key);
    const verified = verifyBackup(sql, encrypted, key);
    const file = path.join(directory, `gcal-${new Date().toISOString().replaceAll(":", "-")}.gcalbak`);
    fs.writeFileSync(file, encrypted, { mode: 0o600, flag: "wx" });
    fs.writeFileSync(
      `${file}.json`,
      JSON.stringify({ at: new Date().toISOString(), restored: true, ...verified }, null, 2),
      { mode: 0o600, flag: "wx" }
    );
    console.log(`Encrypted backup and isolated restore verification complete: ${file}`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { encrypt, decrypt, restoreSummary, verifyBackup };
