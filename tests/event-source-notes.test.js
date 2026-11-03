const { test } = require("node:test");
const assert = require("node:assert/strict");
const { withSourceLink } = require("../src/lib/event-links.js");

test("source notes preserve event identifiers and facts without tracking or sign-in tokens", () => {
  const original = { title: "Concert", details: "Doors 7 PM. Tickets $25." };
  const event = withSourceLink(
    original,
    "https://example.com/event?id=42&utm_source=mail&access_token=private#section"
  );
  assert.equal(event.url, "https://example.com/event?id=42");
  assert.equal(event.details, "Source: https://example.com/event?id=42\n\nDoors 7 PM. Tickets $25.");
  assert.equal(withSourceLink(event, event.url).details, event.details);
  assert.deepEqual(original, { title: "Concert", details: "Doors 7 PM. Tickets $25." });
});
test("notes never turn a non-web source into a website link", () => {
  const event = { details: "From my PDF" };
  assert.equal(withSourceLink(event, "chrome-extension://abc/import.html"), event);
});
