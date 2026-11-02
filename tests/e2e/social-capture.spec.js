const { test, expect } = require("./fixtures");

// Dragging a box around a flyer on a social post (Instagram lays a see-through layer over each picture
// and puts the whole caption in its alt text). Screenshots and OCR are stubbed; the page reading is real.
const FLYER = "Co-Sponsored by\nCornell CSA\nMID-\nAUTUMN\nFESTIVAL\nOCT 2, 2026\n8:00PM - 12:00AM\nHo Plaza";
const CONTENT_SCRIPTS = [
  "src/lib/date-parser.js",
  "src/lib/time-zones.js",
  "src/lib/recurrence.js",
  "src/lib/event-text.js",
  "src/lib/event-parser.js",
  "src/lib/alternatives.js",
  "src/lib/categories.js",
  "src/lib/calendar-url.js",
  "src/lib/event-links.js",
  "src/lib/reminders.js",
  "src/lib/google-calendar.js",
  "src/lib/travel.js",
  "vendor/qr/qrcode.js",
  "src/lib/share.js",
  "vendor/calendar/ical.js",
  "src/lib/calendar-export.js",
  "src/lib/settings.js",
  "src/lib/locale-preferences.js",
  "src/lib/calendar-actions.js",
  "src/lib/structured-data.js",
  "src/lib/selection-geometry.js",
  "src/lib/event-summary.js",
  "src/lib/dom.js",
  "src/ui/theme.js",
  "src/lib/font-files.js",
  "src/content/text-extractor.js",
  "src/content/screenshot.js",
  "src/content/page-events.js",
  "src/content/selection-overlay.js",
  "src/content/progress.js",
  "src/content/card-widgets.js",
  "src/content/event-panel.js",
];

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
    SnapCal.screenshot.captureRegion = async () => ({ preview: "data:,", ocr: "data:," });
    SnapCal.calendarActions.readImage = async () => ocr;
    const opened = new Promise((resolve) => {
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
  expect(result.text).not.toContain("Join CSA");
});

test("the caption fills in only when the flyer itself has no date", async ({ page }) => {
  const result = await captureFlyer(page, { text: "MID- AUTUMN FESTIVAL", headline: "" });
  expect(result.events).toEqual([{ title: "16th Annual Mid-Autumn Festival", date: "2026-10-02", startTime: "20:00" }]);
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

  // When the flyer can't be read, the words the site read in it fill in: not who posted it or when
  // (September 4), and nothing from under the pop-up.
  const unread = await captureFlyer(page, { text: "FREP & TREP", headline: "" }, profile);
  expect(unread.text).not.toMatch(/Mid-Autumn|Gala|Movie night|Photo by|September/);
  expect(unread.events).toEqual([{ title: "Frep & Trep", date: "2026-09-17", startTime: "23:59" }]);
});
