const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { createFingerprinter, normalizeText } = require("../src/lib/fingerprints.js");
const { createEventHistory, MAX_ENTRIES } = require("../src/lib/event-history.js");

function fakeStorage() {
  const data = {};
  return {
    data,
    get: async (name) => (name in data ? { [name]: structuredClone(data[name]) } : {}),
    set: async (items) => Object.assign(data, structuredClone(items)),
  };
}

describe("fingerprints", () => {
  test("normalize text so small differences match", () => {
    assert.equal(normalizeText("  Fall Mixer!! "), "fall mixer");
    assert.equal(normalizeText("Résumé  Review"), "resume review");
  });

  test("are stable in one browser, different across browsers, and never contain the text", async () => {
    const storageA = fakeStorage();
    const first = await createFingerprinter(storageA).fingerprint("event", "fall mixer", "2026-10-16");
    const again = await createFingerprinter(storageA).fingerprint("event", "fall mixer", "2026-10-16");
    const elsewhere = await createFingerprinter(fakeStorage()).fingerprint("event", "fall mixer", "2026-10-16");
    assert.match(first, /^[0-9a-f]{32}$/);
    assert.equal(first, again);
    assert.notEqual(first, elsewhere);
  });
});

describe("event history", () => {
  test("recognizes an event added before, without storing its title", async () => {
    const storage = fakeStorage();
    const history = createEventHistory(storage, createFingerprinter(storage));
    await history.remember({ title: "Fall Mixer", date: "2026-10-16" }, "2026-10-04");

    assert.deepEqual(await history.find({ title: "fall mixer!", date: "2026-10-16" }), { addedOn: "2026-10-04" });
    assert.equal(await history.find({ title: "Fall Mixer", date: "2026-10-17" }), null);
    assert.equal(await history.find({ title: "Spring Mixer", date: "2026-10-16" }), null);
    assert.doesNotMatch(JSON.stringify(storage.data), /mixer/i);
  });

  test("ignores events without a title or date, and can be cleared", async () => {
    const storage = fakeStorage();
    const history = createEventHistory(storage, createFingerprinter(storage));
    await history.remember({ title: "", date: "2026-10-16" }, "2026-10-04");
    await history.remember({ title: "Hack Night", date: "" }, "2026-10-04");
    assert.equal(storage.data.addedEventFingerprints, undefined);

    await history.remember({ title: "Hack Night", date: "2026-10-23" }, "2026-10-04");
    await history.clear();
    assert.equal(await history.find({ title: "Hack Night", date: "2026-10-23" }), null);
  });

  test("forgets one event after Undo and keeps the others", async () => {
    const storage = fakeStorage();
    const history = createEventHistory(storage, createFingerprinter(storage));
    await history.remember({ title: "Fall Mixer", date: "2026-10-16" }, "2026-10-04");
    await history.remember({ title: "Hack Night", date: "2026-10-23" }, "2026-10-04");
    await history.forget({ title: "Fall Mixer", date: "2026-10-16" });
    assert.equal(await history.find({ title: "Fall Mixer", date: "2026-10-16" }), null);
    assert.deepEqual(await history.find({ title: "Hack Night", date: "2026-10-23" }), { addedOn: "2026-10-04" });
  });

  test("keeps a bounded number of entries", async () => {
    const storage = fakeStorage();
    const history = createEventHistory(storage, createFingerprinter(storage));
    storage.data.addedEventFingerprints = Array.from({ length: MAX_ENTRIES }, (_, index) => ({
      key: index.toString(16).padStart(32, "0"),
      addedOn: "2026-01-01",
    }));
    await history.remember({ title: "One more", date: "2026-10-16" }, "2026-10-04");
    assert.equal(storage.data.addedEventFingerprints.length, MAX_ENTRIES);
  });
});
