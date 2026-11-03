const { test, expect } = require("./fixtures");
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
