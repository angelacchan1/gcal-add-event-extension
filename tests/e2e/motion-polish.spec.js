const { test, expect, noOverflow, signIn } = require("./fixtures");

test("tab indicator follows real selection, keyboard navigation and responsive geometry", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/src/import/import.html");
  const tabs = page.getByRole("tablist", { name: "Input type" });
  const indicator = tabs.locator(".sliding-tab-indicator");
  await expect(indicator).toHaveCount(1);
  await page.getByRole("tab", { name: "Text", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Text", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(async () => {
      const a = await indicator.boundingBox();
      const b = await page.getByRole("tab", { name: "Text", exact: true }).boundingBox();
      return Math.abs(a.x - b.x) + Math.abs(a.width - b.width);
    })
    .toBeLessThan(2);
  await page.getByRole("tab", { name: "Text", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Syllabus", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => indicator.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
  await noOverflow(page);
});

test("dialogs animate both directions and native dismissal returns focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/src/personal/personal.html#overview");
  const opener = page.locator("#expand-preview");
  await opener.click();
  const dialog = page.locator("#preview-dialog");
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el).transitionProperty)).toContain("display");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toHaveAttribute("open", "");
  await expect(opener).toBeFocused();
  await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el).display)).toBe("none");
  await signIn(page);
  await page.locator("#app-account-button").click();
  await page.locator("#app-account-menu").press("Escape");
  await expect(page.locator("#app-account-menu")).toBeHidden();
  await expect(page.locator("#app-account-button")).toBeFocused();
});

for (const saves of [true, false])
  test(`review feedback distinguishes ${saves ? "confirmed saves" : "Calendar openings"} and prevents duplicate submits`, async ({
    page,
  }) => {
    await page.goto("/src/import/import.html");
    await page.evaluate((connected) => {
      window.__submitCount = 0;
      window.SnapCal.eventPanel.openEventPanel(
        [{ title: "Motion test", date: "2027-04-22", startTime: "14:00", endTime: "15:00" }],
        {
          source: "text",
          foundText: true,
          container: document.getElementById("card-slot"),
          calendar: {
            connected,
            email: "tester@example.com",
            calendars: [{ id: "primary", name: "My calendar" }],
            locale: { saveDrafts: false },
          },
          onSubmit: () => {
            window.__submitCount++;
            return new Promise((resolve, reject) => {
              window.__finishMotionSave = resolve;
              window.__failMotionSave = reject;
            });
          },
        }
      );
    }, saves);
    await page.getByRole("button", { name: "Add to Calendar", exact: true }).click();
    const busy = page
      .getByRole("button", { name: saves ? "Saving…" : "Opening…", exact: true })
      .filter({ visible: true });
    await expect(busy).toBeDisabled();
    // The success state only shows for 200ms, so a slow runner can miss it between two separate checks.
    // Record every state the button goes through instead, and check the success one was shown disabled.
    const states = await busy.evaluate(
      (button) =>
        new Promise((resolve) => {
          const seen = [];
          const record = () => seen.push({ text: button.textContent, disabled: button.disabled });
          const observer = new MutationObserver(() => {
            record();
            if (seen.some((state) => state.text.startsWith("✓")) && !button.textContent.startsWith("✓")) {
              observer.disconnect();
              resolve(seen);
            }
          });
          observer.observe(button, { childList: true, characterData: true, subtree: true, attributes: true });
          window.__finishMotionSave();
        })
    );
    expect(states).toContainEqual({ text: saves ? "✓ Saved" : "✓ Opened", disabled: true });
    expect(await page.evaluate(() => window.__submitCount)).toBe(1);
    const success = page.getByRole("button", { name: saves ? "✓ Saved" : "✓ Opened", exact: true });
    await expect(success).toHaveCount(0);
  });

test("failed saves restore the action and never show a success state", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.evaluate(() => {
    window.SnapCal.eventPanel.openEventPanel(
      [{ title: "Retry test", date: "2027-04-22", startTime: "14:00", endTime: "15:00" }],
      {
        source: "text",
        foundText: true,
        container: document.getElementById("card-slot"),
        calendar: { connected: true, locale: { saveDrafts: false } },
        onSubmit: async () => {
          throw new Error("Connection failed. Try again.");
        },
      }
    );
  });
  await page.getByRole("button", { name: "Add to Calendar", exact: true }).click();
  await expect(page.getByText("Connection failed. Try again.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to Calendar", exact: true })).toBeEnabled();
  await expect(page.locator('[data-save-state="saved"]')).toHaveCount(0);
});

test("review card closes with a short exit and restores its opener", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/src/import/import.html");
  const opener = page.getByRole("tab", { name: "Text", exact: true });
  await opener.focus();
  await page.evaluate(() => {
    window.SnapCal.eventPanel.openEventPanel(
      [{ title: "Close test", date: "2027-04-22", startTime: "14:00", endTime: "15:00" }],
      {
        source: "text",
        foundText: true,
        container: document.getElementById("card-slot"),
        calendar: { locale: { saveDrafts: false } },
        onSubmit: async () => {},
      }
    );
  });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
});
