const { test, expect, noOverflow, signIn } = require("./fixtures");

// Only the website offers the download; Home is seen by people who already have the extension.
for (const path of ["/site/index.html"]) {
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

test("Home's demo switches between Highlight and Screenshot, and its steps choose the frame", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  const stage = page.locator("#demo-stage .demo-stage");
  await expect(page.getByRole("tab", { name: "Highlight text" })).toHaveAttribute("aria-selected", "true");
  await expect(stage).toHaveAttribute("data-mode", "hl");
  await page.getByRole("tab", { name: "Screenshot" }).click();
  await expect(page.getByRole("tab", { name: "Screenshot" })).toHaveAttribute("aria-selected", "true");
  await expect(stage).toHaveAttribute("data-mode", "ss");
  await expect(stage.locator(".demo-card-chips")).toContainText("Read with OCR");
  // With reduced motion each step is a still frame, chosen from the steps under the stage.
  const steps = page.locator(".demo-steps button");
  await expect(steps).toHaveCount(4);
  await steps.nth(2).click();
  await expect(steps.nth(2)).toHaveAttribute("aria-current", "step");
  await expect(stage.locator('[data-part="box"]')).toHaveClass(/\bon\b/);
  await steps.nth(3).click();
  await expect(stage.locator('[data-part="calendar"]')).toHaveClass(/\bon\b/);
  await noOverflow(page);
});

test("Home's input hands typed event text to Add event", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  await page.getByRole("textbox", { name: "Event details" }).fill("Fall Mixer Fri Oct 16 7-9pm Willard Straight Hall");
  await page.getByRole("button", { name: "Read event", exact: true }).click();
  await expect(page).toHaveURL(/\/src\/import\/import\.html$/);
  await expect(page.locator("#text-input")).toHaveValue(/Fall Mixer/);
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
  // The day's column lists what's on it, in its category's color.
  await expect(day.locator(".day-event")).toContainText("Work");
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

test("Home offers next steps, not a download, since you already have the extension", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/What’s coming up\?/);
  await expect(page.getByRole("link", { name: /Download/ })).toHaveCount(0);
  const setup = page.locator(".home-setup");
  await expect(setup.getByRole("link", { name: "Start", exact: true })).toHaveAttribute("href", /practice=1$/);
  await expect(setup.getByRole("link", { name: "Connect", exact: true })).toHaveAttribute("href", /settings\.html$/);
});

test("Home's demo plays only with motion allowed, and stills otherwise", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/src/personal/personal.html#overview");
  await page.locator("#demo-stage").scrollIntoViewIfNeeded();
  const cursor = page.locator('#demo-stage [data-part="cursor"]');
  const start = await cursor.evaluate((node) => node.style.left);
  await expect.poll(() => cursor.evaluate((node) => node.style.left), { timeout: 5000 }).not.toBe(start);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await cursor.evaluate((node) => getComputedStyle(node).transitionDuration)).toMatch(/^0s/);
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
