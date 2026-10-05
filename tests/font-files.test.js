const { test, describe, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { bytesToBase64, base64ToBytes, readFonts, hasFamily, addToDocument } = require("../src/lib/font-files.js");

describe("base64", () => {
  test("round-trips every byte value", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
  });

  test("handles files larger than one conversion slice", () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => (index * 7) % 256);
    const encoded = bytesToBase64(bytes);
    assert.equal(encoded, Buffer.from(bytes).toString("base64"));
    assert.deepEqual(base64ToBytes(encoded), bytes);
  });

  test("handles empty input", () => {
    assert.equal(bytesToBase64(new Uint8Array(0)), "");
    assert.equal(base64ToBytes("").length, 0);
  });
});

describe("readFonts", () => {
  test("reads each file and keeps its family and characters", async () => {
    const faces = [
      { family: "A", file: "a.woff2", unicodeRange: "U+0000-00FF" },
      { family: "B", file: "b.woff2", unicodeRange: "U+0100-02BA" },
    ];
    const files = { "a.woff2": [1, 2, 3], "b.woff2": [250] };
    const fonts = await readFonts(faces, async (file) => Uint8Array.from(files[file]).buffer);
    assert.deepEqual(fonts, [
      { family: "A", unicodeRange: "U+0000-00FF", data: "AQID" },
      { family: "B", unicodeRange: "U+0100-02BA", data: "+g==" },
    ]);
  });

  test("fails when a file can't be read", async () => {
    const faces = [{ family: "A", file: "missing.woff2", unicodeRange: "" }];
    await assert.rejects(
      readFonts(faces, async () => {
        throw new Error("not found");
      }),
      /not found/
    );
  });
});

/** A document stand-in with a FontFaceSet-like `fonts`. */
function fakeDocument(families = []) {
  const faces = families.map((family) => ({ family }));
  return { fonts: Object.assign(faces, { add: (face) => faces.push(face) }) };
}

describe("hasFamily", () => {
  test("matches quoted and unquoted family names", () => {
    assert.ok(hasFamily(fakeDocument(['"GCal Add Event Sans"']), "GCal Add Event Sans"));
    assert.ok(hasFamily(fakeDocument(["GCal Add Event Sans"]), "GCal Add Event Sans"));
    assert.ok(!hasFamily(fakeDocument(["Inter"]), "GCal Add Event Sans"));
  });

  test("is false when the document has no font list", () => {
    assert.ok(!hasFamily(/** @type {any} */ ({}), "GCal Add Event Sans"));
  });
});

describe("addToDocument", () => {
  const fonts = [
    { family: "GCal Add Event Sans", unicodeRange: "U+0000-00FF", data: "AQID" },
    { family: "GCal Add Event Sans", unicodeRange: "U+0100-02BA", data: "BAU=" },
    { family: "GCal Add Event Mono", unicodeRange: "U+0000-00FF", data: "Bgc=" },
  ];
  /** @type {Array<Record<string, unknown>>} */
  let created = [];

  // Node has no FontFace, so these tests use a stand-in that records what it was given.
  beforeEach(() => {
    created = [];
    globalThis.FontFace = /** @type {any} */ (
      class {
        constructor(family, source, descriptors) {
          this.family = family;
          created.push({ family, size: source.byteLength, ...descriptors });
        }
      }
    );
  });
  afterEach(() => {
    delete globalThis.FontFace;
  });

  test("adds each face with its characters and weights", () => {
    const doc = fakeDocument();
    assert.equal(addToDocument(doc, fonts, "100 900"), 3);
    assert.equal(doc.fonts.length, 3);
    assert.deepEqual(created[0], {
      family: "GCal Add Event Sans",
      size: 3,
      weight: "100 900",
      style: "normal",
      unicodeRange: "U+0000-00FF",
      display: "swap",
    });
  });

  test("skips families the page already has, so repeat runs add nothing", () => {
    const doc = fakeDocument(["GCal Add Event Sans"]);
    assert.equal(addToDocument(doc, fonts, "100 900"), 1);
    assert.equal(addToDocument(doc, fonts, "100 900"), 0);
  });

  test("ignores bad input", () => {
    assert.equal(addToDocument(fakeDocument(), /** @type {any} */ (null), "100 900"), 0);
    assert.equal(
      addToDocument(fakeDocument(), [{ family: "X", unicodeRange: "", data: /** @type {any} */ (5) }], "100 900"),
      0
    );
  });

  test("does nothing where FontFace isn't available", () => {
    delete globalThis.FontFace;
    assert.equal(addToDocument(fakeDocument(), fonts, "100 900"), 0);
  });
});
