const { test, expect, CONTENT_SCRIPTS } = require("./fixtures");

// Dragging a box around a flyer on a social post (Instagram lays a see-through layer over each picture
// and puts the whole caption in its alt text). Screenshots and OCR are stubbed; the page reading is real.
const FLYER = "Co-Sponsored by\nCornell CSA\nMID-\nAUTUMN\nFESTIVAL\nOCT 2, 2026\n8:00PM - 12:00AM\nHo Plaza";

/** Captures the flyer and returns what the card would show. */
async function captureFlyer(page, ocr, url = "/tests/e2e/pages/social-post.html") {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto(url);
  for (const file of CONTENT_SCRIPTS) await page.addScriptTag({ url: `/${file}` });
  return page.evaluate(async (ocr) => {
    const { SnapCal } = window;
    const box = { left: 20, top: 20, right: 420, bottom: 520 };
    const coverage = SnapCal.textExtractor.pictureCoverage(box);
    SnapCal.selectionOverlay.selectRegion = async () => box;
    SnapCal.screenshot.captureRegion = async () => ({ preview: "data:,", image: "data:image/png;base64,aGVsbG8=" });
    SnapCal.calendarActions.readImage = async () => {
      throw new Error("OCR must not run");
    };
    const opened = new Promise((resolve) => {
      let capturedText = "";
      // Model output is deterministic here; these tests exercise selection boundaries, not AI accuracy.
      SnapCal.calendarActions.parseText = async (_text, { media }) => {
        if (media.mimeType !== "image/png") throw new Error("Missing cropped image");
        const text = ocr.text;
        capturedText = _text;
        if (text.includes("OCT 2, 2026"))
          return [
            { title: "Mid-Autumn Festival", date: "2026-10-02", startTime: "20:00", endTime: "", aiExtracted: true },
          ];
        if (text.includes("09.17.26"))
          return [
            {
              title: "FREP & TREP applications",
              date: "2026-09-17",
              startTime: "23:59",
              endTime: "",
              aiExtracted: true,
            },
          ];
        throw new Error("Please provide the event date.");
      };
      const showProgress = SnapCal.progress.showProgress;
      SnapCal.progress.showProgress = (message, options) => {
        if (message === "Please provide the event date.") resolve({ events: [], text: capturedText, error: message });
        return showProgress(message, options);
      };
      SnapCal.eventPanel.openEventPanel = (drafts, options) =>
        resolve({
          events: drafts.map(({ title, date, startTime }) => ({ title, date, startTime })),
          text: options.capturedText,
        });
    });
    SnapCal.pendingRequest = { mode: "screenshot" };
    const main = document.createElement("script");
    main.src = "/src/content/main.js";
    document.head.append(main);
    return { coverage, ...(await opened) };
  }, ocr);
}

test("a flyer under a see-through layer is read as a picture, and its caption adds no events", async ({ page }) => {
  const result = await captureFlyer(page, { text: FLYER, headline: "MID-AUTUMN FESTIVAL" });
  expect(result.coverage).toBe(1);
  expect(result.events).toEqual([{ title: "Mid-Autumn Festival", date: "2026-10-02", startTime: "20:00" }]);
  expect(result.text).toBe("");
});

test("an undated flyer asks for its date without borrowing the hidden caption", async ({ page }) => {
  const result = await captureFlyer(page, { text: "MID- AUTUMN FESTIVAL", headline: "" });
  expect(result.events).toEqual([]);
  expect(result.error).toContain("provide the event date");
  // Only the picture and its instruction are read; the caption in the hidden alt text stays out.
  expect(result.text).not.toContain("16th Annual");
  expect(result.text).not.toContain("Ho Plaza");
});

test("a post opened over a profile reads only the post, not the captions of the pictures under it", async ({
  page,
}) => {
  const profile = "/tests/e2e/pages/social-profile.html";
  const read = await captureFlyer(
    page,
    { text: "FREP\n& TREP\napplications\nDue 09.17.26\n@ 11:59PM\nLINK IN BIO", headline: "FREP & TREP applications" },
    profile
  );
  expect(read.events).toEqual([{ title: "FREP & TREP applications", date: "2026-09-17", startTime: "23:59" }]);

  // An unreadable date must not be filled from hidden captions or background posts.
  const unread = await captureFlyer(page, { text: "FREP & TREP", headline: "" }, profile);
  expect(unread.text).not.toMatch(/Mid-Autumn|Gala|Movie night|Photo by|September/);
  expect(unread.events).toEqual([]);
  expect(unread.error).toContain("provide the event date");
});
