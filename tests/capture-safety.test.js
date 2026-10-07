const { test } = require("node:test");
const assert = require("node:assert/strict");
const { capture } = require("../src/lib/capture-safety.js");
test("captures only when the requester remains active", async () => {
  const api = { query: async () => [{ id: 1 }], captureVisibleTab: async () => "image" };
  assert.equal(await capture(api, { id: 1, windowId: 2 }), "image");
});
test("does not capture a different active tab", async () => {
  let captured = false;
  const api = {
    query: async () => [{ id: 3 }],
    captureVisibleTab: async () => {
      captured = true;
    },
  };
  await assert.rejects(capture(api, { id: 1, windowId: 2 }), /Return/);
  assert.equal(captured, false);
});
test("discards a capture if the user switches tabs during it", async () => {
  let id = 1;
  const api = {
    query: async () => [{ id }],
    captureVisibleTab: async () => {
      id = 3;
      return "wrong image";
    },
  };
  await assert.rejects(capture(api, { id: 1, windowId: 2 }), /changed/);
});
