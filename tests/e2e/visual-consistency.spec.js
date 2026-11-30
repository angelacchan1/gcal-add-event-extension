const { test, expect, signIn, clickTab, noOverflow } = require("./fixtures");
for (const scheme of ["light", "dark"]) {
  test(`capture drawer follows ${scheme} mode and returns focus`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/src/personal/personal.html");
    await signIn(page);
    await clickTab(page, "activity");
    const tabContrast = await page.locator('.product-tabs [aria-selected="true"]').evaluate((node) => {
      const style = getComputedStyle(node);
      const luminance = (color) =>
        color
          .match(/\d+/g)
          .slice(0, 3)
          .map(Number)
          .map((value) => {
            const n = value / 255;
            return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
          })
          .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
      // Underline tabs are see-through: measure against what's behind them.
      let behind = node;
      while (behind && /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(getComputedStyle(behind).backgroundColor))
        behind = behind.parentElement;
      const ink = luminance(style.color),
        surface = luminance(getComputedStyle(behind ?? document.body).backgroundColor);
      return (Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05);
    });
    expect(tabContrast).toBeGreaterThanOrEqual(4.5);
    const opener = page.locator(".history-row .peek-button").first();
    await opener.click();
    const drawer = page.locator(".record-peek");
    await expect(drawer).toBeVisible();
    const brightness = await drawer.evaluate((node) => {
      const values = getComputedStyle(node).backgroundColor.match(/\d+/g).slice(0, 3).map(Number);
      return values.reduce((a, b) => a + b, 0) / 3;
    });
    if (scheme === "dark") expect(brightness).toBeLessThan(80);
    else expect(brightness).toBeGreaterThan(200);
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(opener).toBeFocused();
    await noOverflow(page);
  });
}

test("Planner keeps Add event primary and the recap secondary", async ({ page }) => {
  await page.goto("/src/personal/personal.html");
  await signIn(page);
  const actions = page.locator(".intro-actions");
  await expect(actions.getByRole("link", { name: "Add event", exact: true })).toHaveClass(/primary/);
  // The recap is a link in its own card beside the week (design 2b), never a second primary button.
  await expect(page.locator("#wrapped-button")).not.toHaveClass(/primary/);
  await expect(page.locator("#wrapped-button")).toHaveClass(/sh-link/);
  await page.locator("#wrapped-button").click();
  await expect(page.locator(".wrapped")).toBeVisible();
});

test("Admin confirmations stay readable and clear of navigation and the assistant", async ({ page }, info) => {
  if (info.project.name === "mobile") await page.setViewportSize({ width: 320, height: 844 });
  await page.addInitScript(() => {
    window.__mock.user.role = "admin";
  });
  await page.goto("/src/dashboard/dashboard.html");
  await page.locator(".login-gate button").click();
  await page.locator("#more-button").click();
  await page.locator("#sample-button").click();
  const toast = page.locator(".toast").first();
  await expect(toast).toBeVisible();
  await expect
    .poll(() =>
      toast.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const launcher = document.querySelector(".ai-corner-launcher").getBoundingClientRect();
        const overlaps =
          rect.left < launcher.right &&
          rect.right > launcher.left &&
          rect.top < launcher.bottom &&
          rect.bottom > launcher.top;
        const nav = document.querySelector("#tabs").getBoundingClientRect();
        const navOverlap =
          rect.left < nav.right && rect.right > nav.left && rect.top < nav.bottom && rect.bottom > nav.top;
        return rect.left >= 8 && rect.right <= innerWidth - 8 && !overlaps && !navOverlap;
      })
    )
    .toBe(true);
});
