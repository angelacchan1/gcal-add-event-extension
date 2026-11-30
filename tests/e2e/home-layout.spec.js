const { test, expect, noOverflow } = require("./fixtures");

test("Get started cards contain all text when the capture shortcut is unassigned", async ({ page }, testInfo) => {
  await page.route("**/src/personal/home-start.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `window.chrome.commands.getAll = async () => [{ name: "start-snap", shortcut: "" }];\n${await response.text()}`,
    });
  });
  await page.goto("/src/personal/personal.html#overview");
  await expect(page.locator("#capture-shortcut")).toHaveText("Not set");
  await expect(page.getByRole("button", { name: "Set shortcut", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Set shortcut", exact: true }).click();
  expect(await page.evaluate(() => window.__mock.createdTabs.at(-1).url)).toBe("chrome://extensions/shortcuts");
  await noOverflow(page);
  const overflowing = await page
    .locator(".home-steps li, .home-steps li p, .practice pre")
    .evaluateAll((elements) =>
      elements.filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.textContent)
    );
  expect(overflowing).toEqual([]);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: testInfo.outputPath("home-unassigned-shortcut.png"), fullPage: true });
});

test("every line of Choose a capture stays inside its card at narrower desktop widths", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  await page.evaluate(() => {
    document.getElementById("capture-shortcut").textContent = "Not set — choose one at chrome://extensions/shortcuts";
  });
  for (const width of [780, 960, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const clippedLines = await page
      .locator(".home-steps li")
      .nth(1)
      .evaluate((card) => {
        const bounds = card.getBoundingClientRect();
        const lines = [];
        for (const paragraph of card.querySelectorAll("p")) {
          const range = document.createRange();
          range.selectNodeContents(paragraph);
          for (const rect of range.getClientRects())
            if (rect.left < bounds.left || rect.right > bounds.right || rect.bottom > bounds.bottom)
              lines.push(paragraph.textContent);
        }
        return lines;
      });
    expect(clippedLines, `Clipped text at ${width}px`).toEqual([]);
    await noOverflow(page);
  }
});
