const { test, expect, noOverflow } = require("./fixtures");

test("saved work supports pagination, search, sorting, filters and cards without deleting records", async ({
  page,
}) => {
  await page.goto("/src/workspace/workspace.html");
  await page.evaluate(async () => {
    for (let i = 0; i < 8; i++)
      await window.chrome.runtime.sendMessage({
        type: "DRAFT_SAVE",
        id: `design-${i}`,
        events: [{ title: `Event ${i}`, date: "2027-04-22", startTime: "12:00", endTime: "13:00" }],
        source: "text",
      });
  });
  await page.reload();
  const list = page.locator("#draft-list");
  await expect(list.locator(".entry:visible")).toHaveCount(6);
  await page.getByRole("button", { name: "Show 2 more", exact: true }).click();
  await expect(list.locator(".entry:visible")).toHaveCount(8);
  await expect(list.locator(".entry:visible").nth(6)).toBeFocused();
  await page.locator("#saved-work-sort").selectOption("name");
  await expect(list.locator(".entry:visible h3").first()).toHaveText("Event 0");
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(list).toHaveAttribute("data-layout", "cards");
  await page.locator("#saved-work-search").fill("Event 7");
  await expect(list.locator(".entry:visible")).toHaveCount(1);
  await page.locator("#saved-work-filter").selectOption("saved");
  await expect(page.locator(".list-no-results").first()).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filter" }).click();
  await expect(page.locator("#saved-work-search")).toBeFocused();
  await expect(list.locator(".entry:visible")).toHaveCount(6);
  expect(
    await page.evaluate(async () => (await window.chrome.runtime.sendMessage({ type: "RECOVERY_LIST" })).drafts.length)
  ).toBe(8);
  await noOverflow(page);
});

test("history sorting and pagination preserve filters and keyboard focus", async ({ page }) => {
  await page.goto("/src/personal/personal.html#activity");
  await require("./fixtures").signIn(page);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page.locator(".history-row")).toHaveCount(1);
  await page.evaluate(() =>
    document.dispatchEvent(
      new CustomEvent("accountrecords", {
        detail: Array.from({ length: 25 }, (_, i) => ({
          eventDate: `2027-04-${String(i + 1).padStart(2, "0")}`,
          category: "work",
          inputType: "text",
        })),
      })
    )
  );
  await expect(page.locator(".history-row")).toHaveCount(20);
  await page.getByRole("button", { name: "Show more history" }).click();
  await expect(page.locator(".history-row")).toHaveCount(25);
  await expect(page.locator(".history-row").nth(20)).toBeFocused();
  await page.getByLabel("History sort order").selectOption("oldest");
  await expect(page.locator(".history-row")).toHaveCount(20);
  await expect(page.locator(".history-row time").first()).toHaveText("2027-04-01");
  await page.getByLabel("Search your event history").fill("2027-04-25");
  await expect(page.locator(".history-row")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Show more history" })).toBeHidden();
  await noOverflow(page);
});
