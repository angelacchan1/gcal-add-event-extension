/**
 * Learns categories from the user's corrections. When someone changes the
 * suggested category (say "Coffee chat" from Before lunch to Social), the
 * title's words are remembered with the category they picked, and later
 * events with those words get that category first.
 *
 * Only corrections are learned, and the latest choice for a word wins, so
 * one wrong guess is easy to fix. Words are stored as one-way fingerprints
 * (see fingerprints.js), never as readable text, in this browser only.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./categories.js")} */
  const categories = load("categories", "./categories.js");
  /** @type {typeof import("./fingerprints.js")} */
  const fingerprints = load("fingerprints", "./fingerprints.js");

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
   * @typedef {{ words: Record<string, WordMemory> }} CategoryMemory  keys are word fingerprints
   */

  /** @returns {CategoryMemory} */
  const emptyMemory = () => ({ words: {} });

  /**
   * The distinctive words of a title ("Coffee chat w/ Sam" → coffee, chat, sam).
   * @param {string} title
   * @returns {string[]}
   */
  function keywordsOf(title) {
    const words = fingerprints
      .normalizeText(title)
      .split(" ")
      .filter((word) => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));
    return [...new Set(words)].slice(0, MAX_WORDS_PER_TITLE);
  }

  /**
   * Drops anything malformed from stored data, including readable words saved
   * by older versions (keys must be fingerprints).
   * @param {unknown} raw
   * @returns {CategoryMemory}
   */
  function sanitize(raw) {
    const memory = emptyMemory();
    const words = /** @type {any} */ (raw)?.words;
    if (!words || typeof words !== "object") return memory;
    for (const [key, entry] of Object.entries(words)) {
      if (
        fingerprints.FINGERPRINT_PATTERN.test(key) &&
        categories.isValidCategory(entry?.category) &&
        Number.isInteger(entry.count) &&
        entry.count > 0 &&
        Number.isFinite(entry.updatedAt)
      ) {
        memory.words[key] = { category: entry.category, count: entry.count, updatedAt: entry.updatedAt };
      }
    }
    return memory;
  }

  /**
   * Records that the user chose `categoryId` for a title's words.
   * @param {CategoryMemory} memory
   * @param {string[]} keys fingerprints of the title's keywords
   * @param {string} categoryId
   * @param {number} [now] ms since epoch
   * @returns {CategoryMemory} a new memory (the input isn't changed)
   */
  function learn(memory, keys, categoryId, now = Date.now()) {
    if (!categories.isValidCategory(categoryId)) return memory;
    const words = { ...memory.words };
    for (const key of keys) {
      const previous = words[key];
      const count = previous?.category === categoryId ? previous.count + 1 : 1;
      words[key] = { category: categoryId, count, updatedAt: now };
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
   * The category the user's past corrections point to.
   * @param {CategoryMemory} memory
   * @param {string[]} keys fingerprints of the title's keywords
   * @returns {string|null} null when nothing was learned or the words disagree evenly
   */
  function suggestFromMemory(memory, keys) {
    const votes = new Map();
    for (const key of keys) {
      const entry = memory.words[key];
      if (entry) votes.set(entry.category, (votes.get(entry.category) ?? 0) + entry.count);
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    if (ranked.length === 0 || (ranked[1] && ranked[1][1] === ranked[0][1])) return null;
    return ranked[0][0];
  }

  /**
   * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} storageArea
   * @param {{ fingerprint(kind: string, ...parts: string[]): Promise<string> }} fingerprinter
   */
  function createCategoryMemoryStore(storageArea, fingerprinter) {
    async function get() {
      return sanitize((await storageArea.get(STORAGE_KEY))[STORAGE_KEY]);
    }

    /** @param {string} title */
    const keysOf = (title) => Promise.all(keywordsOf(title).map((word) => fingerprinter.fingerprint("word", word)));

    const store = {
      /** @param {string} title @param {string} categoryId */
      async learn(title, categoryId) {
        await storageArea.set({ [STORAGE_KEY]: learn(await get(), await keysOf(title), categoryId) });
      },
      /**
       * @param {string} title
       * @returns {Promise<string|null>} the learned category, if any
       */
      async suggest(title) {
        return suggestFromMemory(await get(), await keysOf(title));
      },
      async wordCount() {
        return Object.keys((await get()).words).length;
      },
      async clear() {
        await storageArea.set({ [STORAGE_KEY]: emptyMemory() });
      },
      /** Rewrites stored memory without entries older versions kept as readable words. */
      async removeOldEntries() {
        await storageArea.set({ [STORAGE_KEY]: await get() });
      },
    };
    // Chrome storage has no read/modify/write transaction: serialize mutations from overlapping captures.
    let writes = Promise.resolve();
    for (const name of ["learn", "clear", "removeOldEntries"]) {
      const write = store[name];
      store[name] = (...args) => {
        const next = writes.then(() => write(...args));
        writes = next.catch(() => {});
        return next;
      };
    }
    return store;
  }

  const api = {
    STORAGE_KEY,
    MAX_WORDS,
    keywordsOf,
    sanitize,
    learn,
    suggestFromMemory,
    createCategoryMemoryStore,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).categoryMemory = api;
})(globalThis);
