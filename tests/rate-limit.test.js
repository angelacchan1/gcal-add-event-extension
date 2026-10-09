const { test } = require("node:test");
const assert = require("node:assert/strict");

test("rate windows enforce limits, separate keys and reset after a minute", async () => {
  const { allowRequest } = await import("../server/src/rate-limit.js");
  assert.equal(allowRequest("a", 2, 60001), true);
  assert.equal(allowRequest("a", 2, 60002), true);
  assert.equal(allowRequest("a", 2, 60003), false);
  assert.equal(allowRequest("b", 2, 60003), true);
  assert.equal(allowRequest("a", 2, 120001), true);
});
test("bounded fallback fails closed rather than forgetting new flood keys", async () => {
  const { allowRequest } = await import("../server/src/rate-limit.js");
  for (let index = 0; index < 10000; index++) assert.equal(allowRequest(`flood:${index}`, 3, 180000), true);
  assert.equal(allowRequest("overflow", 3, 180000), false);
  assert.equal(allowRequest("overflow", 3, 240000), true);
});
test("binding rejection and failure never bypass protection", async () => {
  const { limited } = await import("../server/src/rate-limit.js");
  assert.equal(await limited({ limit: async () => ({ success: false }) }, "reject", 10), true);
  await assert.rejects(
    limited(
      {
        limit: async () => {
          throw new Error("binding unavailable");
        },
      },
      "failed",
      10
    )
  );
});
test("connection keys never expose raw IP addresses", async () => {
  const { connectionKey } = await import("../server/src/rate-limit.js");
  const ip = "203.0.113.17";
  const key = await connectionKey(new Request("https://example.com", { headers: { "CF-Connecting-IP": ip } }));
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.ok(!key.includes(ip));
  assert.equal(await connectionKey(new Request("https://example.com")), null);
});
