const { test, expect } = require("./fixtures");

test("choosing a syllabus through the visible upload area opens the picker and starts extraction", async ({ page }) => {
  await page.goto("/src/import/import.html#syllabus");
  const selecting = page.waitForEvent("filechooser");
  await page.locator("#syllabus-drop").click();
  await (
    await selecting
  ).setFiles({
    name: "syllabus.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nSyllabus source\n%%EOF"),
  });
  await expect(page.locator("#syllabus-review")).toBeVisible();
  await expect(page.locator("#syllabus-status")).toContainText("date");
});

test("image import sends the image to Gemini and never requests OCR", async ({ page }) => {
  await page.goto("/src/import/import.html#image");
  await page.locator("#file-input").setInputFiles(require.resolve("../../site/assets/demo-image.webp"));
  await page.getByRole("button", { name: "Extract details", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Visual event");
  const messages = await page.evaluate(() => window.__mock.messages);
  const extraction = messages.find((message) => message.type === "AI_EXTRACT");
  expect(extraction.media.mimeType).toMatch(/^image\//);
  expect(extraction.media.data.length).toBeGreaterThan(100);
  expect(messages.some((message) => ["OCR_IMAGE", "OCR_RECOGNIZE"].includes(message.type))).toBe(false);
});

test("a syllabus PDF is sent directly without local text extraction or OCR", async ({ page }) => {
  const pdf = Buffer.from("%PDF-1.4\nA selected syllabus test source\n%%EOF");
  await page.goto("/src/import/import.html");
  await page.evaluate(() => {
    window.SnapCal.pdfText.readPdf = async () => {
      throw new Error("Local PDF extraction must not run");
    };
  });
  await page.locator("#tab-syllabus").click();
  await page
    .locator("#syllabus-file")
    .setInputFiles({ name: "syllabus.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.locator("#syllabus-review")).toBeVisible();
  const messages = await page.evaluate(() => window.__mock.messages);
  const extraction = messages.find((message) => message.type === "AI_EXTRACT");
  expect(extraction.media).toEqual({ mimeType: "application/pdf", data: pdf.toString("base64") });
  expect(messages.some((message) => ["OCR_IMAGE", "OCR_RECOGNIZE"].includes(message.type))).toBe(false);
});
