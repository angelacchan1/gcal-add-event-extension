const { test, expect, noOverflow } = require("./fixtures");
for (const path of [
  "/src/personal/personal.html",
  "/src/import/import.html",
  "/src/workspace/workspace.html",
  "/src/settings/settings.html",
  "/src/welcome/welcome.html",
  "/src/dashboard/dashboard.html",
  "/src/dashboard/operations.html",
  "/src/popup/popup.html",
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
