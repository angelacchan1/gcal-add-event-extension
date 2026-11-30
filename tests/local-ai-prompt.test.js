const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { render, OUTPUT } = require("../scripts/sync-local-ai-prompt.js");
const prompt = require("../src/lib/local-ai-prompt.js");

test("the on-device AI gets the server's current instructions for Gemini (run npm run local-ai:prompt)", async () => {
  assert.equal(fs.readFileSync(OUTPUT, "utf8"), await render());
});

test("the instructions name the capture's date, time zone, and preferences", () => {
  const text = prompt.instructions({
    mode: "extract",
    today: "2026-10-04",
    timeZone: "America/New_York",
    dateOrder: "day-first",
    duration: 30,
  });
  assert.match(text, /Task: extract\. Today: 2026-10-04 \(Sunday\)\. User time zone: America\/New_York\./);
  assert.match(text, /Numeric date preference: day-first\. Default event duration: 30 minutes\./);
});
