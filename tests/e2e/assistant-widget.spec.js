const { test, expect, noOverflow } = require("./fixtures");
for (const path of [
  "/src/personal/personal.html",
  "/src/import/import.html",
  "/src/workspace/workspace.html",
  "/src/settings/settings.html",
  "/src/welcome/welcome.html",
  "/src/dashboard/dashboard.html",
  "/src/dashboard/operations.html",
]) {
  test(`assistant corner opens, preserves a draft and restores focus on ${path}`, async ({ page }) => {
    await page.goto(path);
    const launcher = page.getByRole("button", { name: "Open AI assistant", exact: true });
    await expect(launcher).toBeVisible();
    await expect(page.locator("#ai-corner iframe")).toHaveCount(0);
    await launcher.click();
    const frame = page.frameLocator("#ai-corner iframe");
    const source = frame.getByLabel("What would you like to plan?");
    await source.fill("Team lunch next Tuesday");
    await expect(frame.locator("#ai-corner")).toHaveCount(0);
    await source.press("Escape");
    await expect(launcher).toBeFocused();
    await expect(page.locator("#ai-corner-panel")).toBeHidden();
    await launcher.click();
    await expect(source).toHaveValue("Team lunch next Tuesday");
    await noOverflow(page);
    await page.screenshot({
      path: `/tmp/gcal-corner-${path.includes("personal") ? "home" : "page"}-${test.info().project.name}.png`,
    });
  });
}

test("Escape closes the assistant only when you're using it, not while typing elsewhere on the page", async ({
  page,
}) => {
  await page.goto("/src/settings/settings.html");
  await page.evaluate(() => {
    const field = document.createElement("input");
    field.id = "elsewhere";
    field.setAttribute("aria-label", "Elsewhere");
    document.querySelector("main").prepend(field);
  });
  await page.getByRole("button", { name: "Open AI assistant", exact: true }).click();
  const panel = page.locator("#ai-corner-panel");
  await expect(panel).toBeVisible();
  await page.getByLabel("Elsewhere").press("Escape");
  await expect(panel).toBeVisible();
  await page.getByRole("button", { name: "Close AI assistant" }).first().focus();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("the toolbar popup has no AI assistant", async ({ page }) => {
  await page.goto("/src/popup/popup.html");
  await expect(page.locator("body")).toBeVisible();
  await expect(page.locator("#ai-corner")).toHaveCount(0);
  await expect(page.locator('script[src$="assistant-widget.js"]')).toHaveCount(0);
});
