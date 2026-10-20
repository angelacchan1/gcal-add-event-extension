const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../src/lib/pdf-text.js"), "utf8");
for (const step of ["getPage", "getTextContent", "render", "ocr", "success"]) {
  test(`PDF worker is released after ${step}`, async () => {
    let destroyed = 0;
    const fail = () => {
      throw new Error("Read failed");
    };
    const page = {
      getTextContent: async () => (step === "getTextContent" ? fail() : { items: [] }),
      getViewport: () => ({ width: 10, height: 10 }),
      render: () => ({ promise: step === "render" ? Promise.reject(new Error("Render failed")) : Promise.resolve() }),
      cleanup() {},
    };
    const pdfjs = {
      getDocument: () => ({
        promise: Promise.resolve({ numPages: 1, getPage: async () => (step === "getPage" ? fail() : page) }),
        destroy: async () => {
          destroyed++;
        },
      }),
    };
    const context = {
      module: { exports: {} },
      pdfjs,
      document: { createElement: () => ({ getContext: () => ({}), toDataURL: () => "data:image/png;base64,test" }) },
    };
    vm.runInNewContext(
      source.replace(
        /function loadPdfJs\(\) \{[\s\S]*?\n {2}\}/,
        "function loadPdfJs() { return Promise.resolve(pdfjs); }"
      ),
      context
    );
    const work = context.module.exports.readPdf(new Blob(["pdf"]), {
      onScannedPage: async () => (step === "ocr" ? fail() : "Text"),
    });
    if (step === "success") assert.equal((await work).text, "Text");
    else await assert.rejects(work, /failed/i);
    assert.equal(destroyed, 1);
  });
}
