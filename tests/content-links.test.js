const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Code that runs on websites (the card, toast, selection tool) can't link to the extension's own pages:
// Chrome blocks that navigation ("… is blocked", ERR_BLOCKED_BY_CLIENT). It asks the background to open them.
test("website-side code never links straight to an extension page", () => {
  const dir = path.join(__dirname, "../src/content");
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    const pageLinks = [...source.matchAll(/getURL\(\s*["'`][^"'`]*\.html/g)].map((match) => match[0]);
    assert.deepEqual(pageLinks, [], `${file} links to an extension page; send a message to the background instead`);
  }
});
