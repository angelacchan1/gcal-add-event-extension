const { test, expect, noOverflow, signIn } = require("./fixtures");

for (const path of ["/src/personal/personal.html#overview", "/site/index.html"]) {
  test(`Download now preserves file download and opens installation guide on ${path}`, async ({ page }) => {
    await page.goto(path);
    const button = page.getByRole("link", { name: "Download now", exact: true });
    const pending = page.waitForEvent("download");
    await button.click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe("gcal-add-event-extension.zip");
    const guide = page.getByRole("dialog", { name: "Make it yours in a minute." });
    await expect(guide).toBeVisible();
    await expect(guide).toContainText("Load unpacked");
    await expect(guide.getByRole("link", { name: "Download again" })).toHaveAttribute("href", /\.zip$/);
    await noOverflow(page);
    await page.keyboard.press("Escape");
    await expect(guide).toBeHidden();
    await expect(button).toBeFocused();
  });
}

test("four-color demo stages reveal fields and place a sample event without saving", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  await page.locator("#play-previews").click();
  await expect(page.locator('.demo-journey [aria-current="step"]')).toHaveText("Capture");
  const next = page.getByRole("button", { name: "Next demonstration step" });
  await next.click();
  await expect(page.locator('.demo-journey [aria-current="step"]')).toHaveText("Extract");
  await next.click();
  await expect(page.locator('.demo-journey [aria-current="step"]')).toHaveText("Review");
  await expect(page.locator(".demo-form input")).toHaveCount(4);
  await next.click();
  await expect(page.locator('.demo-journey [aria-current="step"]')).toHaveText("Calendar");
  await page.getByRole("button", { name: "Place sample event", exact: true }).click();
  await expect(page.locator(".demo-placed-event")).toHaveCount(1);
  await expect(page.locator(".demo-placement-status")).toContainText("No event has been saved");
  await expect(page.locator(".demo-calendar-link")).toHaveAttribute("href", /^https:\/\/calendar.google.com\//);
  expect(
    await page.evaluate(() => window.__mock.messages.some((m) => ["ADD_EVENTS", "OPEN_CALENDAR"].includes(m.type)))
  ).toBe(false);
  await noOverflow(page);
});

test("preview expansion and Escape restore focus to the invoking control", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  const opener = page.locator("#expand-preview");
  await opener.click();
  await expect(page.locator("#preview-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#preview-dialog")).toBeHidden();
  await expect(opener).toBeFocused();
  await page.locator(".capture-demo").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#preview-dialog")).toBeVisible();
  await page.locator("#close-preview").click();
  await expect(page.locator(".capture-demo")).toBeFocused();
});

test("glass search retains keyboard navigation and dismissal", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  const opener = page.getByRole("button", { name: "Search your events and pages" });
  await opener.click();
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.getByRole("combobox").fill("settings");
  await expect(page.getByRole("option").first()).toContainText("Settings");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(page.locator(".app-palette")).toBeHidden();
  await expect(opener).toBeFocused();
});

test("calendar day selection retains focus and opens glass day details", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-20T12:00:00-04:00"));
  await page.goto("/src/personal/personal.html#overview");
  await signIn(page);
  const day = page.locator('#week-grid [data-day="2026-10-22"]');
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed", "true");
  await expect(day).toBeFocused();
  await expect(page.locator("#agenda-title")).toContainText("Events on");
  await expect(page.locator("#agenda")).toContainText("Work");
  await page.keyboard.press("Escape");
  await expect(day).toHaveAttribute("data-preview-dismissed", "true");
  await noOverflow(page);
});

test("progress pill updates stages, completes, and shows asynchronous action failures", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.addScriptTag({ url: "/src/content/progress.js" });
  await page.evaluate(() => {
    window.__pill = window.SnapCal.progress.showProgress("Reading image…");
    window.__pill.update("Preparing event…");
  });
  await expect(page.locator("#snapcal-progress").getByRole("status")).toHaveText("Preparing event…");
  await page.evaluate(() => window.__pill.complete("Ready to review", 10000));
  await expect(page.locator("#snapcal-progress [data-state='complete']")).toBeVisible();
  await expect(page.locator("#snapcal-progress").getByRole("status")).toHaveText("Ready to review");
  await page.evaluate(() =>
    window.SnapCal.progress.showProgress("Try again", {
      loading: false,
      action: {
        label: "Retry",
        run: async () => {
          throw new Error("Offline. Try again.");
        },
      },
    })
  );
  await page.locator("#snapcal-progress").getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("#snapcal-progress").getByRole("status")).toHaveText("Offline. Try again.");
  await expect(page.locator("#snapcal-progress").getByRole("button", { name: "Retry" })).toBeEnabled();
});

test("packaged Home offers installation instructions when its own ZIP is absent", async ({ page }) => {
  await page.route("**/site/downloads/*.zip", (route) => route.fulfill({ status: 404, body: "Missing" }));
  await page.goto("/src/personal/personal.html#overview");
  const guideLink = page.getByRole("link", { name: "Installation guide", exact: true });
  await expect(guideLink).toBeVisible();
  await guideLink.click();
  await expect(page.locator(".download-guide-status")).toContainText("already using the extension");
  await expect(page.getByRole("link", { name: "Download again", exact: true })).toBeHidden();
  await expect(page).toHaveURL(/#overview$/);
});

test("detail reveals and calendar placement respect motion preferences", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/src/personal/personal.html#overview");
  await page.locator("#play-previews").click();
  await page.getByRole("button", { name: "Next demonstration step" }).click();
  await page.getByRole("button", { name: "Next demonstration step" }).click();
  expect(
    await page
      .locator(".demo-form label")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName)
  ).toBe("demo-detail-enter");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await page
      .locator(".demo-form label")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName)
  ).toBe("none");
  await page.getByRole("button", { name: "Next demonstration step" }).click();
  await page.getByRole("button", { name: "Place sample event", exact: true }).click();
  expect(await page.locator(".demo-placed-event").evaluate((node) => getComputedStyle(node).animationName)).toBe(
    "none"
  );
  await expect(page.getByRole("button", { name: "Replay", exact: true })).toBeVisible();
});

test("progress wrapper returns task results and keeps failure feedback visible", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.addScriptTag({ url: "/src/content/progress.js" });
  const result = await page.evaluate(() =>
    window.SnapCal.progress.withProgress(
      "Reading…",
      async (progress) => {
        progress.update("Preparing…");
        return 42;
      },
      { successMessage: "Ready to review" }
    )
  );
  expect(result).toBe(42);
  await expect(page.locator("#snapcal-progress").getByRole("status")).toHaveText("Ready to review");
  const failure = await page.evaluate(() =>
    window.SnapCal.progress
      .withProgress("Reading…", async () => {
        throw new Error("Cannot read this image");
      })
      .catch((error) => error.message)
  );
  expect(failure).toBe("Cannot read this image");
  await expect(page.locator("#snapcal-progress [data-state='error']")).toBeVisible();
  await expect(page.locator("#snapcal-progress").getByRole("status")).toHaveText("Cannot read this image");
});
