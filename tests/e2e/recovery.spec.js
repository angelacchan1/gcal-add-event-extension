const { test, expect, noOverflow } = require("./fixtures");

test("a closed draft is recoverable on another page and can be deleted", async ({ page }) => {
  await page.goto("/src/import/import.html?practice=1");
  await page.getByLabel("Title", { exact: true }).fill("Saved draft with a long but readable title");
  await expect(page.getByText("Draft saved on this device for 7 days.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.goto("/src/workspace/workspace.html");
  await expect(page.locator("#draft-list")).toContainText("Saved draft with a long but readable title");
  await page.getByRole("link", { name: "Resume review", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Saved draft with a long but readable title");
  await page.getByText("More actions", { exact: true }).click();
  await page.getByRole("button", { name: "Delete this draft" }).click();
  await page.goto("/src/workspace/workspace.html");
  await expect(page.locator("#draft-list")).toContainText("No unfinished drafts.");
  await noOverflow(page);
});

test("review actions distinguish opening from saving and identify the connected destination", async ({ page }) => {
  await page.goto("/src/import/import.html?practice=1");
  await expect(page.getByRole("button", { name: "Open in Calendar", exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.__mock.connected = true;
  });
  await page.evaluate(() => globalThis.SnapCal.eventPanel.closeOpenPanel());
  await page.locator("#tab-text").click();
  await page.locator("#text-input").fill("Team review October 22, 2026 2pm to 3pm");
  await page.getByRole("button", { name: "Find the event" }).click();
  await expect(page.getByRole("button", { name: "Save to Calendar", exact: true })).toBeVisible();
  await expect(page.getByText("Save to tester@example.com. Calendar: My calendar.", { exact: true })).toBeVisible();
  await noOverflow(page);
});

test("field validation is associated and a blank title cannot save", async ({ page }) => {
  await page.goto("/src/import/import.html?practice=1");
  const title = page.getByLabel("Title", { exact: true });
  await title.fill("");
  await expect(title).toHaveAttribute("aria-invalid", "true");
  await expect(title).toHaveAttribute("aria-describedby", "snapcal-validation");
  await page.getByRole("button", { name: "Open in Calendar", exact: true }).click();
  await expect(page.getByText("Add an event title and valid date first.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__mock.messages.some((m) => m.type === "OPEN_CALENDAR"))).toBe(false);
});

test("image preparation rotates a real image and crop/contrast controls do not run OCR prematurely", async ({
  page,
}) => {
  await page.goto("/src/import/import.html");
  await page.locator("#file-input").setInputFiles(require.resolve("../../site/assets/demo-image.webp"));
  await expect(page.locator("#read-prepared")).toBeEnabled();
  await expect
    .poll(() => page.locator("#preview-image").evaluate((image) => image.complete && image.naturalWidth > 0))
    .toBe(true);
  const before = await page
    .locator("#preview-image")
    .evaluate((image) => ({ width: image.naturalWidth, height: image.naturalHeight }));
  await page.getByText("Prepare image", { exact: true }).click();
  await page.locator("#rotate-right").click();
  await expect(page.locator("#read-prepared")).toBeEnabled();
  await expect.poll(() => page.locator("#preview-image").evaluate((image) => image.naturalWidth)).toBe(before.height);
  expect(await page.evaluate(() => window.__mock.messages.some((m) => m.type === "OCR_IMAGE"))).toBe(false);
  await noOverflow(page);
});

test("ICS imports display real event details with a review before any Calendar request", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.locator("#ics-input").setInputFiles({
    name: "event.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20261022T140000Z\r\nDTEND:20261022T150000Z\r\nSUMMARY:Imported class\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    ),
  });
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Imported class");
  expect(
    await page.evaluate(() => window.__mock.messages.some((m) => ["ADD_EVENTS", "OPEN_CALENDAR"].includes(m.type)))
  ).toBe(false);
  await noOverflow(page);
});

test("locale settings persist, privacy deletion requires explicit confirmation and layouts fit", async ({
  page,
}, info) => {
  await page.goto("/src/settings/settings.html");
  await page.locator("#date-order").selectOption("day-first");
  await page.locator("#clock-format").selectOption("24");
  await page.reload();
  await expect(page.locator("#date-order")).toHaveValue("day-first");
  await expect(page.locator("#clock-format")).toHaveValue("24");
  await noOverflow(page);
  await page.screenshot({ path: info.outputPath("locale-settings.png"), fullPage: true });
  await page.goto("/src/workspace/workspace.html");
  await page.getByText("Delete local data", { exact: true }).first().click();
  await expect(page.locator("#delete-local")).toBeDisabled();
  await page.locator("#delete-consent").check();
  await expect(page.locator("#delete-local")).toBeEnabled();
  await noOverflow(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("saved-work.png"), fullPage: true });
});

test("operational status is hidden from an ordinary signed-in user", async ({ page }) => {
  await page.goto("/src/dashboard/operations.html");
  await page.getByRole("button", { name: "Sign in with Google", exact: true }).click();
  await expect(page.locator("#operations")).toBeHidden();
  await expect(page.getByText("This account does not have admin access.", { exact: true })).toBeVisible();
});

test("an authorized admin can load and refresh private operations after sign-in", async ({ page }) => {
  await page.addInitScript(() => {
    window.__mock.user.role = "admin";
  });
  await page.goto("/src/dashboard/operations.html");
  await page.getByRole("button", { name: "Sign in with Google", exact: true }).click();
  await expect(page.locator("#operations")).toBeVisible();
  await expect(page.locator("#ops-status")).toContainText("Last checked");
  await page.getByRole("button", { name: "Refresh status" }).click();
  await expect(page.locator("#ops-error")).toBeHidden();
  await noOverflow(page);
});

test("syllabus selections and edited titles can be recovered as an editable draft", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.locator("#tab-syllabus").click();
  // Next year's dates, so they're always upcoming (and picked), whatever today is.
  const year = (await page.evaluate(() => new Date().getFullYear())) + 1;
  await page
    .locator("#syllabus-text")
    .fill(`CS 101\nOctober 22, ${year}: Midterm exam\nOctober 29, ${year}: Homework due`);
  await page.getByRole("button", { name: "Find every date" }).click();
  await expect(page.locator("#timeline .item-title")).toHaveCount(2);
  await page.locator("#timeline .item-title").first().fill("Renamed midterm exam");
  await expect
    .poll(() => page.evaluate(async () => JSON.stringify((await window.__mock.recovery.list()).drafts)))
    .toContain("Renamed midterm exam");
  await page.goto("/src/workspace/workspace.html");
  await expect(page.locator("#draft-list")).toContainText("Renamed midterm exam");
  await page.getByRole("link", { name: "Resume review", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(/Renamed midterm exam/);
  await noOverflow(page);
});

test("closing an imported event restores the result placeholder", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.locator("#ics-input").setInputFiles({
    name: "event.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20261022T140000Z\r\nDTEND:20261022T150000Z\r\nSUMMARY:Imported class\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    ),
  });
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Imported class");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("#placeholder")).toHaveJSProperty("hidden", false);
  await expect(page.locator("#snapcal-event-panel")).toHaveCount(0);
});

test("a slow image read cannot replace a newer text review", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.locator("#file-input").setInputFiles(require.resolve("../../site/assets/demo-image.webp"));
  await expect(page.locator("#read-prepared")).toBeEnabled();
  await page.evaluate(() => {
    window.SnapCal.calendarActions.readTextInImage = () =>
      new Promise((resolve) => {
        window.__finishOcr = resolve;
      });
  });
  await page.locator("#read-prepared").click();
  await page.locator("#tab-text").click();
  await page.locator("#text-input").fill("New meeting October 22, 2026 2pm to 3pm");
  await page.getByRole("button", { name: "Find the event" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("New meeting");
  await page.evaluate(() => window.__finishOcr("Old meeting October 23, 2026 at 4pm"));
  await page.waitForTimeout(300);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("New meeting");
  await expect(page.locator("#placeholder")).toBeHidden();
});

test("repeated quick-add submissions cannot save the same event twice", async ({ page }) => {
  await page.addInitScript(() => {
    window.__mock.connected = true;
  });
  await page.goto("/src/popup/popup.html");
  await expect(page.locator("#mode-chip")).toBeVisible();
  await page.locator("#quick-input").fill("Meeting October 22, 2026 at 2pm");
  await page.evaluate(() => {
    window.__saveCalls = 0;
    window.SnapCal.calendarActions.sendToCalendar = (events) => {
      window.__saveCalls++;
      return new Promise((resolve) => {
        window.__finishSave = () => resolve({ mode: "direct", created: [], events });
      });
    };
    const form = document.getElementById("quick-form");
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => window.__saveCalls)).toBe(1);
  await expect(page.locator("#quick-input")).toHaveAttribute("readonly", "");
  await page.evaluate(() => window.__finishSave());
  await expect(page.locator("#quick-done")).toBeVisible();
  expect(await page.evaluate(() => window.__saveCalls)).toBe(1);
});
