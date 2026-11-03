const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const background = fs.readFileSync(require.resolve("../src/background.js"), "utf8");
function accountReader() {
  let token = "first";
  let now = 1000;
  let calls = 0;
  const context = {
    CALENDAR_ACCOUNT_CACHE_MS: 30000,
    Date: { now: () => now },
    calendarAccess: { withToken: (run) => run(token) },
    calendarClient: {
      connectedEmail: async (value) => {
        calls++;
        return value + "@example.com";
      },
      listCalendars: async (value) => {
        calls++;
        return [{ id: value }];
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(
    background.slice(
      background.indexOf("let calendarAccountCache ="),
      background.indexOf("/** Whether the user connected")
    ),
    context
  );
  return {
    read: context.readCalendarAccount,
    calls: () => calls,
    setToken: (value) => (token = value),
    advance: (ms) => (now += ms),
  };
}
test("repeated captures reuse Calendar metadata without refetching both Google endpoints", async () => {
  const state = accountReader();
  assert.equal((await state.read()).email, "first@example.com");
  assert.equal((await state.read()).email, "first@example.com");
  assert.equal(state.calls(), 2);
});
test("Calendar metadata refreshes on token changes, expiry and explicit refresh", async () => {
  const state = accountReader();
  await state.read();
  state.setToken("second");
  assert.equal((await state.read()).email, "second@example.com");
  assert.equal(state.calls(), 4);
  state.advance(30001);
  await state.read();
  assert.equal(state.calls(), 6);
  await state.read(true);
  assert.equal(state.calls(), 8);
});
test("text screenshots encode only their preview, while image screenshots keep the OCR crop", async () => {
  let encodes = 0;
  const context = {
    window: { innerWidth: 1000 },
    chrome: { runtime: { sendMessage: async () => ({ ok: true, dataUrl: "image" }) } },
    requestAnimationFrame: (run) => run(),
    Image: class {
      naturalWidth = 1000;
      naturalHeight = 800;
      set src(_value) {
        this.onload();
      }
    },
    document: {
      createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => `png-${++encodes}` }),
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../src/content/screenshot.js"), "utf8"), context);
  const box = { left: 0, top: 0, right: 100, bottom: 100 };
  const text = await context.SnapCal.screenshot.captureRegion(box, { includeOcr: false });
  assert.equal(encodes, 1);
  assert.equal(text.ocr, "");
  const image = await context.SnapCal.screenshot.captureRegion(box);
  assert.equal(encodes, 3);
  assert.ok(image.ocr);
});
