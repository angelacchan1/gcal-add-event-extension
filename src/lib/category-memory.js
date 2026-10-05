/**
 * Learns categories from the user's corrections. When someone changes the
 * suggested category (say "Coffee chat" from Before lunch to Social), the
 * title's words are remembered with the category they picked, and later
 * events with those words get that category first.
 *
 * Only corrections are learned, and the latest choice for a word wins, so
 * one wrong guess is easy to fix. Stored in this browser only.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./categories.js")} */
  const categories = load("categories", "./categories.js");

  const STORAGE_KEY = "categoryMemory";
  const MAX_WORDS = 500;
  const MAX_WORDS_PER_TITLE = 8;
  const STOP_WORDS = new Set(
    (
      "the and for with from into onto your our their this that these those are was were will can has have " +
      "not all any who what when where how new event events day week month year join meet come free "
    )
      .trim()
      .split(/\s+/)
  );

  /**
   * @typedef {{ category: string, count: number, updatedAt: number }} WordMemory
   * @typedef {{ words: Record<string, WordMemory> }} CategoryMemory
   */

  /** @returns {CategoryMemory} */
  const emptyMemory = () => ({ words: {} });

  /**
   * The distinctive words of a title ("Coffee chat w/ Sam" → coffee, chat, sam).
   * @param {string} title
   * @returns {string[]}
   */
  function keywordsOf(title) {
    const words = String(title ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));
    return [...new Set(words)].slice(0, MAX_WORDS_PER_TITLE);
  }

  /**
   * Drops anything malformed from stored data.
   * @param {unknown} raw
   * @returns {CategoryMemory}
   */
  function sanitize(raw) {
    const memory = emptyMemory();
    const words = /** @type {any} */ (raw)?.words;
    if (!words || typeof words !== "object") return memory;
    for (const [word, entry] of Object.entries(words)) {
      if (
        /^[a-z0-9]{3,40}$/.test(word) &&
        categories.isValidCategory(entry?.category) &&
        Number.isInteger(entry.count) &&
        entry.count > 0 &&
        Number.isFinite(entry.updatedAt)
      ) {
        memory.words[word] = { category: entry.category, count: entry.count, updatedAt: entry.updatedAt };
      }
    }
    return memory;
  }

  /**
   * Records that the user chose `categoryId` for a title.
   * @param {CategoryMemory} memory
   * @param {string} title
   * @param {string} categoryId
   * @param {number} [now] ms since epoch
   * @returns {CategoryMemory} a new memory (the input isn't changed)
   */
  function learn(memory, title, categoryId, now = Date.now()) {
    if (!categories.isValidCategory(categoryId)) return memory;
    const words = { ...memory.words };
    for (const word of keywordsOf(title)) {
      const previous = words[word];
      const count = previous?.category === categoryId ? previous.count + 1 : 1;
      words[word] = { category: categoryId, count, updatedAt: now };
    }
    // Forget the least recently used words beyond the limit.
    const entries = Object.entries(words);
    if (entries.length > MAX_WORDS) {
      entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
      return { words: Object.fromEntries(entries.slice(0, MAX_WORDS)) };
    }
    return { words };
  }

  /**
   * The category the user's past corrections point to for a title.
   * @param {CategoryMemory} memory
   * @param {string} title
   * @returns {string|null} null when nothing was learned or the words disagree evenly
   */
  function suggestFromMemory(memory, title) {
    const votes = new Map();
    for (const word of keywordsOf(title)) {
      const entry = memory.words[word];
      if (entry) votes.set(entry.category, (votes.get(entry.category) ?? 0) + entry.count);
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    if (ranked.length === 0 || (ranked[1] && ranked[1][1] === ranked[0][1])) return null;
    return ranked[0][0];
  }

  /**
   * Suggests a category, preferring what the user taught it over the built-in rules.
   * @param {object} draft an event draft
   * @param {CategoryMemory} [memory]
   * @returns {{ id: string, learned: boolean }}
   */
  function suggest(draft, memory = emptyMemory()) {
    const learned = suggestFromMemory(memory, draft.title);
    return learned ? { id: learned, learned: true } : { id: categories.suggestCategory(draft), learned: false };
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   */
  function createCategoryMemoryStore(storageArea) {
    async function get() {
      return sanitize((await storageArea.get(STORAGE_KEY))[STORAGE_KEY]);
    }
    return {
      get,
      /** @param {string} title @param {string} categoryId */
      async learn(title, categoryId) {
        await storageArea.set({ [STORAGE_KEY]: learn(await get(), title, categoryId) });
      },
      async wordCount() {
        return Object.keys((await get()).words).length;
      },
      async clear() {
        await storageArea.set({ [STORAGE_KEY]: emptyMemory() });
      },
    };
  }

  const api = {
    STORAGE_KEY,
    MAX_WORDS,
    keywordsOf,
    sanitize,
    learn,
    suggestFromMemory,
    suggest,
    createCategoryMemoryStore,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).categoryMemory = api;
})(globalThis);
