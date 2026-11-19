const { test, expect } = require("@playwright/test");

// Real bundled WASM, not the mocked OCR used by UI tests. Optional packs need network access.
for (const language of ["eng", "spa", "fra", "deu"]) {
  test(`bundled OCR recognizes an image in ${language}`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "The same worker runs on both viewport sizes.");
    test.skip(
      language !== "eng" && !process.env.GCAL_TEST_OCR_PACKS,
      "Set GCAL_TEST_OCR_PACKS=1 to verify downloadable models."
    );
    test.setTimeout(120000);
    await page.addInitScript(() => {
      window.chrome = {
        runtime: {
          getURL: (path) => new URL(`/${path}`, location.origin).href,
          sendMessage: async () => ({}),
          onMessage: {
            addListener: (listener) => {
              // The OCR engine's listener comes first; the on-device AI (local-ai.js) adds its own after it.
              window.__ocrListener ??= listener;
            },
          },
        },
      };
    });
    const requests = [];
    page.on("request", (request) => {
      if (!request.url().startsWith("http://127.0.0.1:")) requests.push(request.url());
    });
    await page.goto("/src/offscreen/ocr.html");
    if (language !== "eng") await page.evaluate((lang) => globalThis.SnapCal.ocrLanguages.download(lang), language);
    const response = await page.evaluate((lang) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 160;
      const context = canvas.getContext("2d");
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "black";
      context.font = "48px Arial";
      context.fillText("Design review October 22 2026 14:00", 30, 90);
      return new Promise((resolve) =>
        window.__ocrListener(
          { target: "offscreen", type: "OCR_RECOGNIZE", dataUrl: canvas.toDataURL(), language: lang },
          {},
          resolve
        )
      );
    }, language);
    expect(response.ok, response.error).toBe(true);
    expect(response.text).toMatch(/Design review/i);
    expect(response.text).toContain("2026");
    expect(
      requests.every((url) =>
        /^https:\/\/raw\.githubusercontent\.com\/tesseract-ocr\/tessdata_fast\/4\.1\.0\/(spa|fra|deu)\.traineddata$/.test(
          url
        )
      )
    ).toBe(true);
  });
}

test("bundled OCR picks out a flyer's headline by its size", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "The same worker runs on both viewport sizes.");
  test.setTimeout(120000);
  await page.addInitScript(() => {
    window.chrome = {
      runtime: {
        getURL: (path) => new URL(`/${path}`, location.origin).href,
        sendMessage: async () => ({}),
        onMessage: {
          addListener: (listener) => {
            // The OCR engine's listener comes first; the on-device AI (local-ai.js) adds its own after it.
            window.__ocrListener ??= listener;
          },
        },
      },
    };
  });
  await page.goto("/src/offscreen/ocr.html");
  const response = await page.evaluate(async () => {
    // The extension's own font, so the flyer looks the same on every computer (CI's Linux has no Arial).
    const font = new FontFace("Flyer Sans", "url(/vendor/fonts/plus-jakarta-sans-latin.woff2)", { weight: "200 800" });
    document.fonts.add(await font.load());
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 700;
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "black";
    context.font = "28px 'Flyer Sans'";
    context.fillText("Co-Sponsored by Cornell SA", 40, 60);
    context.font = "800 110px 'Flyer Sans'";
    context.fillText("SPRING", 40, 230);
    context.fillText("GALA", 40, 360);
    context.font = "40px 'Flyer Sans'";
    context.fillText("April 4, 2027 at 7pm", 40, 500);
    context.fillText("Willard Straight Hall", 40, 580);
    return new Promise((resolve) =>
      window.__ocrListener(
        { target: "offscreen", type: "OCR_RECOGNIZE", dataUrl: canvas.toDataURL(), language: "eng" },
        {},
        resolve
      )
    );
  });
  expect(response.ok, response.error).toBe(true);
  expect(response.text).toMatch(/April\s*4,\s*2027/);
  // Big text is read too, not skipped (Tesseract.js's default layout mode skips it).
  expect(response.text).toMatch(/SPRING\s+GALA/);
  expect(response.headline).toBe("SPRING GALA");
});
