const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { practiceText } = require("../src/lib/practice-event.js");
const { parseEvents } = require("../src/lib/event-parser.js");

test("practice event stays in the future across a year boundary and parses correctly", () => {
  const now = new Date(2026, 11, 31, 12);
  const text = practiceText(now);
  assert.match(text, /2027-01-01/);
  const [event] = parseEvents(text, now);
  assert.equal(event.title, "Practice event");
  assert.equal(event.date, "2027-01-01");
  assert.equal(event.startTime, "14:00");
  assert.equal(event.endTime, "15:00");
});
test("Home opens on first install but never on updates", () => {
  const source = fs.readFileSync(require.resolve("../src/background.js"), "utf8");
  const start = source.indexOf("chrome.runtime.onInstalled.addListener((details) => {");
  const stop = source.indexOf("// Older versions", start);
  let listener;
  const tabs = [];
  const sandbox = {
    chrome: {
      runtime: {
        onInstalled: {
          addListener: (fn) => {
            listener = fn;
          },
        },
        getURL: (path) => path,
      },
      tabs: {
        create: async (tab) => {
          tabs.push(tab);
        },
      },
    },
    reportUsage: () => {},
  };
  vm.runInNewContext(source.slice(start, stop) + "});", sandbox);
  listener({ reason: "update" });
  assert.equal(tabs.length, 0);
  listener({ reason: "install" });
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].url, "src/personal/personal.html#overview");
});
