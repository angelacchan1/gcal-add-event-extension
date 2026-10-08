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
test("a quick second snap waits out Chrome's capture limit and tries once more", async () => {
  let calls = 0;
  const api = {
    query: async () => [{ id: 1 }],
    captureVisibleTab: async () => {
      calls += 1;
      if (calls === 1) throw new Error("This request exceeds the MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota.");
      return "image";
    },
  };
  assert.equal(await capture(api, { id: 1, windowId: 2 }, { retryDelayMs: 1 }), "image");
  assert.equal(calls, 2);
});
test("other capture errors aren't retried", async () => {
  let calls = 0;
  const api = {
    query: async () => [{ id: 1 }],
    captureVisibleTab: async () => {
      calls += 1;
      throw new Error("Cannot access contents of the page.");
    },
  };
  await assert.rejects(capture(api, { id: 1, windowId: 2 }, { retryDelayMs: 1 }), /Cannot access/);
  assert.equal(calls, 1);
});
