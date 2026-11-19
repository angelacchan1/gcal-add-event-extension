const { test, expect, CONTENT_SCRIPTS } = require("./fixtures");
test("a selected line does not capture neighboring events in the same text node", async ({ page }) => {
  await page.goto("/site/privacy.html");
  await page.setContent(
    '<div id="events" style="white-space:pre;font:20px/40px sans-serif">First event November 10 at 2 PM\nSecond event November 11 at 3 PM\nThird event November 12 at 4 PM</div>'
  );
  await page.addScriptTag({ url: "/src/content/text-extractor.js" });
  const text = await page.evaluate(() => {
    const node = document.querySelector("#events").firstChild;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, node.textContent.indexOf("\n"));
    const rect = range.getBoundingClientRect();
    return window.SnapCal.textExtractor.extractTextInBox({
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    });
  });
  expect(text).toContain("First event");
  expect(text).not.toContain("Second event");
  expect(text).not.toContain("Third event");
});

test("local highlight enrichment keeps one selected performance on a page with eighteen dates", async ({ page }) => {
  await page.goto("/tests/e2e/pages/chat-app.html");
  for (const file of CONTENT_SCRIPTS) await page.addScriptTag({ url: `/${file}` });
  await page.evaluate(() => {
    const s = window.SnapCal;
    s.calendarActions.parseText = async () => [
      { title: "Tour concert", date: "2027-04-02", startTime: "19:45", endTime: "20:45" },
    ];
    s.calendarActions.calendarStatus = async () => ({
      preferences: { afterCapture: "card" },
      connected: false,
      calendars: [],
    });
    s.calendarActions.withCategories = async (events) => events;
    s.calendarActions.loadTheme = async () => "system";
    s.fontFiles.hasFamily = () => true;
    s.pageEvents.collectPageEvents = () => ({
      microdata: [],
      jsonLd: Array.from({ length: 18 }, (_, i) =>
        JSON.stringify({
          "@type": "Event",
          name: "Tour concert",
          startDate: `2027-04-${String(i + 1).padStart(2, "0")}T19:45:00Z`,
        })
      ),
    });
    s.eventPanel.openEventPanel = async (events) => {
      window.__selectedEvents = events;
    };
    s.pendingRequest = { mode: "highlight", fromFrame: true, selectionText: "Tour concert April 2, 2027 at 7:45 PM" };
  });
  await page.addScriptTag({ url: "/src/content/main.js" });
  await expect.poll(() => page.evaluate(() => window.__selectedEvents?.length)).toBe(1);
  expect(await page.evaluate(() => window.__selectedEvents[0].date)).toBe("2027-04-02");
});
