const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  keywordsOf,
  learn,
  suggestFromMemory,
  sanitize,
  createCategoryMemoryStore,
  MAX_WORDS,
} = require("../src/lib/category-memory.js");
const { createFingerprinter } = require("../src/lib/fingerprints.js");

const EMPTY = { words: {} };
// Stand-in fingerprints (32 hex characters) for unit tests of the pure functions.
const key = (word) => Buffer.from(word.padEnd(16, "_").slice(0, 16)).toString("hex");

function fakeStorage() {
  const data = {};
  return {
    data,
    get: async (name) => (name in data ? { [name]: structuredClone(data[name]) } : {}),
    set: async (items) => Object.assign(data, structuredClone(items)),
  };
}

describe("category memory", () => {
  test("keeps the distinctive words of a title", () => {
    assert.deepEqual(keywordsOf("Coffee chat with Sam @ 10"), ["coffee", "chat", "sam"]);
    assert.deepEqual(keywordsOf("The Event"), []);
  });

  test("suggests what the user chose for the same words", () => {
    const memory = learn(EMPTY, [key("coffee"), key("chat")], "social", 1);
    assert.equal(suggestFromMemory(memory, [key("coffee"), key("sam")]), "social");
    assert.equal(suggestFromMemory(memory, [key("lab")]), null);
  });

  test("the latest choice for a word wins", () => {
    let memory = learn(EMPTY, [key("coffee")], "social", 1);
    memory = learn(memory, [key("coffee")], "work", 2);
    assert.equal(suggestFromMemory(memory, [key("coffee")]), "work");
  });

  test("returns nothing when learned words disagree evenly", () => {
    let memory = learn(EMPTY, [key("coffee")], "social", 1);
    memory = learn(memory, [key("standup")], "work", 2);
    assert.equal(suggestFromMemory(memory, [key("coffee"), key("standup")]), null);
  });

  test("forgets the oldest words beyond the limit", () => {
    let memory = EMPTY;
    for (let index = 0; index < MAX_WORDS + 5; index += 1) memory = learn(memory, [key(`w${index}`)], "work", index);
    assert.equal(Object.keys(memory.words).length, MAX_WORDS);
    assert.equal(key("w0") in memory.words, false);
  });

  test("drops readable words saved by older versions, invalid categories, and junk", () => {
    assert.equal(learn(EMPTY, [key("coffee")], "party-time"), EMPTY);
    const stored = {
      words: {
        coffee: { category: "social", count: 1, updatedAt: 1 }, // old, readable: removed
        [key("lab")]: { category: "academic", count: 2, updatedAt: 1 },
        [key("bad")]: { category: "nope", count: 1, updatedAt: 1 },
      },
    };
    assert.deepEqual(Object.keys(sanitize(stored).words), [key("lab")]);
  });
});

describe("category memory store", () => {
  test("learns from a title, suggests for similar titles, and never stores the words", async () => {
    const storage = fakeStorage();
    const store = createCategoryMemoryStore(storage, createFingerprinter(storage));
    await store.learn("Coffee chat with alumni", "social");
    assert.equal(await store.suggest("Coffee with Sam"), "social");
    assert.equal(await store.suggest("Soccer practice"), null);
    assert.doesNotMatch(JSON.stringify(storage.data.categoryMemory), /coffee|chat|alumni/i);
    assert.equal(await store.wordCount(), 3);
    await store.clear();
    assert.equal(await store.wordCount(), 0);
  });

  test("removes old readable entries when asked", async () => {
    const storage = fakeStorage();
    storage.data.categoryMemory = { words: { coffee: { category: "social", count: 1, updatedAt: 1 } } };
    await createCategoryMemoryStore(storage, createFingerprinter(storage)).removeOldEntries();
    assert.deepEqual(storage.data.categoryMemory, { words: {} });
  });
});
