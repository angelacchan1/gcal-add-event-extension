const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../src/background.js"), "utf8");
const method = source.slice(source.indexOf("  AI_EXTRACT:"), source.indexOf("  OPEN_AI_REVIEW:"));
// What Gemini (and the on-device AI) are told about a capture: today, the time zone, and the preferences.
const input = source.slice(
  source.indexOf("async function extractionInput("),
  source.indexOf("/** @param {chrome.runtime.MessageSender} sender */\nasync function handleCapture(")
);
function setup({ signedIn = true, switchAccount = false, status = 0 } = {}) {
  const calls = [];
  let reads = 0;
  const context = {
    SnapCal: {
      googleAuth: {
        session: async () => (signedIn ? { user: { id: switchAccount && reads++ ? "other" : "owner" } } : null),
        api: async (path, init) => {
          calls.push({ path, input: JSON.parse(init.body) });
          if (status) throw Object.assign(new Error(`The server answered ${status}.`), { status });
          return { events: [], questions: ["Which date?"], summary: "Clarify" };
        },
      },
    },
    localeSettings: async () => ({ timeZone: "America/New_York", dateOrder: "day-first", duration: 45 }),
    timeZones: { browserTimeZone: () => "UTC" },
  };
  vm.createContext(context);
  vm.runInContext(input, context);
  vm.runInContext(`globalThis.extract = ({${method}}).AI_EXTRACT`, context);
  return { extract: context.extract, calls };
}
test("capture routes only approved source and saved preferences to the Gemini endpoint", async () => {
  const { extract, calls } = setup();
  await extract({ text: "Selected event", consent: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/v1/ai/plan");
  assert.equal(calls[0].input.text, "Selected event");
  assert.equal(calls[0].input.timeZone, "America/New_York");
  assert.equal(calls[0].input.dateOrder, "day-first");
  assert.equal(calls[0].input.duration, 45);
  assert.equal(calls[0].input.consent, true);
});
test("capture refuses missing consent, oversized text and signed-out users without provider calls", async () => {
  const { extract, calls } = setup();
  await assert.rejects(extract({ text: "Private source" }), /Approve/);
  await assert.rejects(extract({ text: "x".repeat(100001), consent: true }), /100,000/);
  assert.equal(calls.length, 0);
  const guest = setup({ signedIn: false });
  await assert.rejects(guest.extract({ text: "Selected event", consent: true }), /Sign in/);
  assert.equal(guest.calls.length, 0);
});
test("capture discards a Gemini response when the account changes", async () => {
  const { extract } = setup({ switchAccount: true });
  await assert.rejects(extract({ text: "Selected event", consent: true }), /account changed/);
});

test("capture forwards image media to the authenticated Gemini endpoint", async () => {
  const { extract, calls } = setup();
  const media = { mimeType: "image/png", data: "aGVsbG8=" };
  await extract({ text: "", media, consent: true });
  assert.deepEqual(calls[0].input.media, media);
});

test("a reached Gemini limit is marked, so the capture is read on this computer instead", async () => {
  const limited = setup({ status: 429 });
  await assert.rejects(limited.extract({ text: "Selected event", consent: true }), { code: "ai-limit" });
  // Other failures aren't a limit, and stay errors.
  const broken = setup({ status: 503 });
  await assert.rejects(broken.extract({ text: "Selected event", consent: true }), (error) => !error.code);
});
