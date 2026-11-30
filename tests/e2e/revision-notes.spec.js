const { test, expect, signIn, noOverflow } = require("./fixtures");

/** Puts one confirmed save in this device's Save history. */
async function seedReceipt(page, title) {
  await page.evaluate(async (title) => {
    const store = window.SnapCal.recoveryStore.createStore(window.chrome.storage.local);
    await store.receipt({
      mode: "saved",
      email: "tester@example.com",
      calendarId: "primary",
      events: [{ title, date: "2026-11-13", startTime: "14:00" }],
      created: [{ id: "evt1", calendarId: "primary", htmlLink: "https://calendar.google.com/calendar/event?eid=1" }],
    });
  }, title);
}

test("top-bar search finds an event you added and opens it in Save history", async ({ page }) => {
  await page.goto("/src/settings/settings.html");
  await seedReceipt(page, "Club fair");
  await page.keyboard.press("Control+K");
  const input = page.getByRole("combobox", { name: "Search your events and pages" });
  await expect(input).toHaveAttribute("placeholder", "Search your events, drafts, and pages");
  // An empty search is still a menu of places, not a list of every event.
  await expect(page.getByRole("option").filter({ hasText: "Club fair" })).toHaveCount(0);
  await input.fill("club fair");
  const result = page.getByRole("option").filter({ hasText: "Club fair" });
  await expect(result).toContainText("Saved event");
  await input.press("Enter");
  await expect(page).toHaveURL(/workspace\.html\?q=Club%20fair#receipts$/);
  await expect(page.locator("#saved-work-search")).toHaveValue("Club fair");
  await expect(page.locator("#receipt-list h3").filter({ visible: true })).toHaveText(["Club fair"]);
});

test("the top-bar search label is never cut off", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "the bar shows only the icon on phones");
  await page.goto("/src/settings/settings.html");
  const label = page.locator(".app-nav-search-label");
  const fits = await label.evaluate((node) => {
    const kbd = node.closest(".app-nav-search-pill").querySelector("kbd").getBoundingClientRect();
    return node.getBoundingClientRect().right <= kbd.left;
  });
  expect(fits).toBe(true);
});

test("Saved work's section switcher moves within the page and marks where you are", async ({ page }) => {
  await page.goto("/src/workspace/workspace.html");
  await page.locator(".section-nav").getByRole("link", { name: "Save History" }).click();
  await expect(page).toHaveURL(/workspace\.html#receipts$/);
  await expect(page.locator(".section-nav a[aria-current='true']")).toContainText("Save history");
  await expect(page.locator("#receipts .section-title")).toBeFocused();
  await expect(page.locator("#receipts .section-title")).toBeInViewport();
  await noOverflow(page);
});

test("layout toggles on Home and Saved work use the same segmented control", async ({ page }) => {
  await page.goto("/src/personal/personal.html");
  await signIn(page);
  const planner = page.locator(".planner-layout-toggle");
  await page.goto("/src/workspace/workspace.html");
  const saved = page.locator(".list-layout-options");
  await expect(saved).toHaveClass(/sh-segmented/);
  const look = (locator) =>
    locator.locator("button[aria-pressed='true']").evaluate((node) => {
      const s = getComputedStyle(node);
      return { background: s.backgroundColor, color: s.color, radius: s.borderRadius };
    });
  const savedLook = await look(saved);
  await page.goto("/src/personal/personal.html#planner");
  await expect(planner).toHaveClass(/sh-segmented/);
  expect(await look(planner)).toEqual(savedLook);
});

test("Privacy & data buttons are as tall as the row's other controls, not taller", async ({ page }) => {
  await page.goto("/src/workspace/workspace.html#privacy");
  for (const name of ["Disconnect Calendar", "Revoke at Google"]) {
    const height = await page
      .getByRole(name === "Revoke at Google" ? "link" : "button", { name, exact: true })
      .evaluate((node) => node.getBoundingClientRect().height);
    expect(height).toBeLessThanOrEqual(40);
    expect(height).toBeGreaterThanOrEqual(36);
  }
});

test("Settings dropdown arrows sit clear of the rounded edge", async ({ page }) => {
  await page.goto("/src/settings/settings.html");
  const select = page.locator("select:visible").first();
  const style = await select.evaluate((node) => {
    const s = getComputedStyle(node);
    return { padding: parseFloat(s.paddingInlineEnd), position: s.backgroundPositionX };
  });
  expect(style.padding).toBeGreaterThanOrEqual(44);
  expect(style.position).toContain("23px");
});

test("Settings' section list marks the section you jump to, not the one above it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "phones show the sections without the side list");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/src/settings/settings.html");
  const nav = page.locator(".settings-nav");
  for (const name of ["Travel time", "Reminders", "Appearance", "Drafts & History", "Adding events"]) {
    const link = nav.getByRole("link", { name, exact: true });
    await link.click();
    // Marked at once, and still marked once the page has finished scrolling there.
    await expect(link).toHaveAttribute("aria-current", "true");
    await page.waitForTimeout(900);
    await expect(nav.locator('a[aria-current="true"]')).toHaveCount(1);
    await expect(link).toHaveAttribute("aria-current", "true");
  }
  // Scrolling by hand marks the section whose heading is under the bar.
  await page.evaluate(() => {
    const travel = document.getElementById("travel-section");
    scrollTo({ top: scrollY + travel.getBoundingClientRect().top - 80, behavior: "instant" });
  });
  await expect(nav.getByRole("link", { name: "Travel time", exact: true })).toHaveAttribute("aria-current", "true");
});
