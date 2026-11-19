const { test, expect, noOverflow, signIn } = require("./fixtures");

for (const [name, url, control] of [
  ["Settings", "/src/settings/settings.html", "#live-duplicates"],
  ["Privacy & data", "/src/workspace/workspace.html#privacy", "#draft-saving"],
]) {
  test(`${name} switches stay compact, contain the thumb, and work with a keyboard`, async ({ page }) => {
    await page.goto(url);
    const input = page.locator(control);
    await input.focus();
    const wasChecked = await input.isChecked();
    await input.press("Space");
    await expect(input).toBeChecked({ checked: !wasChecked });
    for (const state of [true, false]) {
      await input.setChecked(state);
      await expect
        .poll(async () =>
          input.evaluate((node) => {
            const track = node.getBoundingClientRect();
            const thumb = node.nextElementSibling.getBoundingClientRect();
            const target = node.parentElement.getBoundingClientRect();
            return (
              track.height <= 32 &&
              target.height >= 44 &&
              thumb.top >= track.top &&
              thumb.bottom <= track.bottom &&
              thumb.left >= track.left &&
              thumb.right <= track.right
            );
          })
        )
        .toBe(true);
    }
    await noOverflow(page);
  });
}

for (const [name, url] of [
  ["Settings", "/src/settings/settings.html"],
  ["saved-work filters", "/src/workspace/workspace.html"],
  ["Activity filters", "/src/personal/personal.html#activity"],
  ["event review", "/src/import/import.html?practice=1"],
]) {
  test(`${name} dropdowns reserve space for an inset arrow`, async ({ page }) => {
    await page.goto(url);
    if (name === "Activity filters") {
      await signIn(page);
      await page.evaluate(() => (location.hash = "activity"));
      await expect(page.locator("#activity-view")).toBeVisible();
    }
    if (name === "event review") {
      await page.getByRole("button", { name: "Extract details", exact: true }).click();
      await expect(page.locator("#snapcal-event-panel")).toBeVisible();
    }
    const selects = page.locator("select:visible");
    expect(await selects.count()).toBeGreaterThan(0);
    for (const select of await selects.all()) {
      const style = await select.evaluate((node) => {
        const s = getComputedStyle(node);
        return { padding: parseFloat(s.paddingInlineEnd), image: s.backgroundImage, appearance: s.appearance };
      });
      expect(style.padding).toBeGreaterThanOrEqual(32);
      expect(style.appearance).toBe("none");
      expect(style.image).toContain("linear-gradient");
    }
    await noOverflow(page);
  });
}

test("high-contrast mode keeps the system dropdown affordance", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/src/settings/settings.html");
  const select = page.locator("select:visible").first();
  expect(await select.evaluate((node) => getComputedStyle(node).appearance)).toBe("auto");
  await select.focus();
  await expect(select).toBeFocused();
});
