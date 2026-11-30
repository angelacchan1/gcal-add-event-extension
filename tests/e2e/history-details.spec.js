const { test, expect, signIn } = require("./fixtures");

test("History shows each event's title, says when it was only opened in Calendar, and deletes on a second click", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__historyDetails = { "record-1": { title: "Career fair", opened: true } };
  });
  await page.goto("/src/personal/personal.html#overview");
  await signIn(page);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  const row = page.locator(".history-row").first();
  await expect(row).toContainText("Career fair");
  await expect(row).toContainText("Opened in Calendar, not confirmed");

  await row.locator(".peek-button").click();
  await expect(page.locator(".peek-context")).toContainText("Career fair");
  await page.keyboard.press("Escape");

  // Searching finds it by title.
  await page.getByRole("searchbox", { name: "Search your event history" }).fill("career");
  await expect(page.locator(".history-row")).toHaveCount(1);

  const remove = row.getByRole("button", { name: "Delete", exact: true });
  await remove.click();
  await expect(row.getByRole("button", { name: /Confirm deleting Career fair/ })).toBeVisible();
  expect(await page.evaluate(() => window.__historyDeleted ?? [])).toEqual([]);
  await row.getByRole("button", { name: /Confirm deleting/ }).click();
  await expect.poll(() => page.evaluate(() => window.__historyDeleted)).toEqual(["record-1"]);
  await expect(page.locator(".history-row")).toHaveCount(0);
});

test("the dashboard keeps its events after a refresh, even when they load after the sign-in check", async ({
  page,
}) => {
  await page.goto("/src/personal/personal.html#overview");
  await signIn(page);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page.locator(".history-row")).toHaveCount(1);
  await page.addInitScript(() => {
    window.__eventsDelay = 400;
  });
  await page.reload();
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page.locator(".history-row")).toHaveCount(1);
});

test("titles show on the dashboard, and opened events missing from Google Calendar say so", async ({ page }) => {
  await page.addInitScript(() => {
    window.__historyDetails = { "record-1": { title: "Career fair", opened: true } };
    window.__historyChecked = { "record-1": "missing" };
  });
  await page.goto("/src/personal/personal.html#overview");
  await signIn(page);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page.locator(".history-row").first()).toContainText("Not found in Google Calendar");
  await expect(page.locator(".history-row").first()).toContainText("Career fair");
});
