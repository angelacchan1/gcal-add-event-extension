/** Data-only language downloads. The engine and all executable code remain bundled. */
(function (global) {
  "use strict";
  const CACHE = "gcal-ocr-languages-v1";
  const TESSERACT_CACHE = "gcal-extra-v1";
  const ORIGIN = "https://raw.githubusercontent.com/*";
  const PACKS = Object.freeze({
    spa: {
      name: "Spanish",
      bytes: 2294433,
      sha256: "6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464",
    },
    fra: { name: "French", bytes: 1130365, sha256: "ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca" },
    deu: { name: "German", bytes: 1525436, sha256: "19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d" },
  });
  const url = (language) =>
    `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/${language}.traineddata`;
  async function verified(response, language) {
    const model = PACKS[language];
    if (!model || !response?.ok) throw new Error("This language pack is not installed. Download it in Settings.");
    const data = await response.arrayBuffer();
    if (data.byteLength !== model.bytes) throw new Error("Language download was incomplete. Retry in Settings.");
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
    if (hash !== model.sha256) throw new Error("Language integrity check failed. The model was not loaded.");
    return new Uint8Array(data);
  }
  async function installed() {
    const cache = await caches.open(CACHE);
    const result = [];
    for (const code of Object.keys(PACKS)) if (await cache.match(url(code))) result.push(code);
    return result;
  }
  async function download(language) {
    if (!PACKS[language]) throw new Error("Unknown OCR language.");
    const response = await fetch(url(language), {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(60000),
    });
    if (Number(response.headers.get("content-length")) > 4000000)
      throw new Error("Language file is unexpectedly large.");
    const data = await verified(response, language);
    await (await caches.open(CACHE)).put(url(language), new Response(data));
  }
  async function read(language) {
    return verified(await (await caches.open(CACHE)).match(url(language)), language);
  }
  // Tesseract 7's bundled idb-keyval adapter uses these store and key names.
  async function seedCache(language) {
    const data = await read(language);
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onupgradeneeded = () => request.result.createObjectStore("keyval");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("keyval", "readwrite");
        transaction.objectStore("keyval").put(data, `${TESSERACT_CACHE}/${language}.traineddata`);
        transaction.oncomplete = () => {
          db.close();
          resolve(undefined);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };
      };
    });
  }
  async function remove(language) {
    if (!PACKS[language]) throw new Error("Unknown OCR language.");
    await (await caches.open(CACHE)).delete(url(language));
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onupgradeneeded = () => request.result.createObjectStore("keyval");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("keyval", "readwrite");
        transaction.objectStore("keyval").delete(`${TESSERACT_CACHE}/${language}.traineddata`);
        transaction.oncomplete = () => {
          db.close();
          resolve(undefined);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };
      };
    });
  }
  const api = { CACHE, TESSERACT_CACHE, ORIGIN, PACKS, installed, download, read, remove, verified, seedCache };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).ocrLanguages = api;
})(globalThis);
