// The homepage's playground runs a copy of the parser (site/assets/parser); it must match src/lib.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { FILES, OUTPUT } = require("../scripts/sync-site-parser.js");

test("the website's parser copy matches the extension's (run `npm run site:parser`)", () => {
  for (const file of FILES) {
    const source = fs.readFileSync(path.join(__dirname, "..", "src", "lib", file), "utf8");
    const copy = fs.readFileSync(path.join(OUTPUT, file), "utf8");
    assert.equal(copy, source, `${file} is out of date`);
  }
});
