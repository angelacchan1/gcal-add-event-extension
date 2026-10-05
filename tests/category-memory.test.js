const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  keywordsOf,
  learn,
  suggestFromMemory,
  suggest,
  sanitize,
  createCategoryMemoryStore,
  MAX_WORDS,
} = require("../src/lib/category-memory.js");

const EMPTY = { words: {} };

describe("category memory", () => {
  test("keeps the distinctive words of a title", () => {
    assert.deepEqual(keywordsOf("Coffee chat with Sam @ 10"), ["coffee", "chat", "sam"]);
    assert.deepEqual(keywordsOf("The Event"), []);
  });

  test("suggests what the user chose for similar titles", () => {
    const memory = learn(EMPTY, "Coffee chat with advisor", "social", 1);
    assert.equal(suggestFromMemory(memory, "Coffee with Sam"), "social");
    assert.equal(suggestFromMemory(memory, "Lab meeting"), null);
  });

  test("the latest choice for a word wins", () => {
    let memory = learn(EMPTY, "Coffee chat", "social", 1);
    memory = learn(memory, "Coffee chat", "work", 2);
    assert.equal(suggestFromMemory(memory, "Coffee"), "work");
  });

  test("returns nothing when learned words disagree evenly", () => {
    let memory = learn(EMPTY, "Coffee", "social", 1);
    memory = learn(memory, "Standup", "work", 2);
    assert.equal(suggestFromMemory(memory, "Coffee standup"), null);
  });

  test("prefers learned choices over the built-in rules", () => {
    const memory = learn(EMPTY, "Club soccer", "social", 1);
    assert.deepEqual(suggest({ title: "Club soccer practice" }, memory), { id: "social", learned: true });
    assert.deepEqual(suggest({ title: "Soccer practice" }, EMPTY), { id: "fitness", learned: false });
  });

  test("forgets the oldest words beyond the limit", () => {
    let memory = EMPTY;
    for (let index = 0; index < MAX_WORDS + 5; index += 1) memory = learn(memory, `word${index}x`, "work", index);
    assert.equal(Object.keys(memory.words).length, MAX_WORDS);
    assert.equal("word0x" in memory.words, false);
  });

  test("ignores invalid categories and bad stored data", () => {
    assert.equal(learn(EMPTY, "Coffee", "party-time"), EMPTY);
    assert.deepEqual(
      sanitize({ words: { ok: { category: "work", count: 1, updatedAt: 1 }, bad: { category: "nope" } } }),
      EMPTY
    );
    assert.deepEqual(Object.keys(sanitize({ words: { coffee: { category: "work", count: 2, updatedAt: 1 } } }).words), [
      "coffee",
    ]);
  });

  test("store learns, counts, and clears", async () => {
    const data = {};
    const storage = {
      get: async (key) => (key in data ? { [key]: data[key] } : {}),
      set: async (items) => Object.assign(data, items),
    };
    const store = createCategoryMemoryStore(storage);
    await store.learn("Coffee chat", "social");
    assert.equal(await store.wordCount(), 2);
    await store.clear();
    assert.equal(await store.wordCount(), 0);
  });
});
