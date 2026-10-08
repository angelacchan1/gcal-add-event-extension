const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isImageFile, imageFromDrop } = require("../src/lib/image-input.js");

test("recognizes images by type, or by name when the type is blank (iPhone photos on Windows)", () => {
  assert.equal(isImageFile({ type: "image/png", name: "flyer.png" }), true);
  assert.equal(isImageFile({ type: "image/heic", name: "IMG_1.HEIC" }), true);
  assert.equal(isImageFile({ type: "", name: "IMG_1.HEIC" }), true);
  assert.equal(isImageFile({ type: "", name: "poster.JPG" }), true);
  assert.equal(isImageFile({ type: "", name: "notes.txt" }), false);
  assert.equal(isImageFile({ type: "application/pdf", name: "syllabus.pdf" }), false);
  assert.equal(isImageFile({ type: "text/plain", name: "fake.png" }), false, "a stated type wins over the name");
  assert.equal(isImageFile(null), false);
});

test("a dropped image is found among other files", () => {
  const files = [
    { type: "text/plain", name: "a.txt" },
    { type: "", name: "IMG_2.heic" },
  ];
  assert.equal(imageFromDrop({ files }), files[1]);
  assert.equal(imageFromDrop({ files: [] }), null);
  assert.equal(imageFromDrop(null), null);
});
