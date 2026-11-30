const { test, expect, signIn, signOut, noOverflow, clickTab } = require("./fixtures.js");
const HOME = "/src/personal/personal.html";

test.describe("1. Public navigation and responsive layout", () => {
  test("Overview, About and Support remain usable without login", async ({ page }) => {
    await page.goto(HOME);
    for (const view of ["about", "support", "overview"]) {
      await clickTab(page, view);
      await expect(page.locator(`#${view}-view`)).toBeVisible();
      await noOverflow(page);
    }
    await expect(page.locator("#tab-planner")).toBeHidden();
  });
});
test.describe("2. Capture selector and inline carousel", () => {
  test("all sources and arrows update the selected preview", async ({ page }) => {
    await page.goto(HOME);
    for (const mode of ["highlight", "click", "image"]) {
      const button = page.locator(`[data-demo="${mode}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await page.locator("#inline-preview-next").click();
    await expect(page.locator('[data-demo="highlight"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator("#inline-preview-previous").click();
    await expect(page.locator('[data-demo="image"]')).toHaveAttribute("aria-pressed", "true");
    await noOverflow(page);
  });
});
test.describe("3. User-perspective demonstrations", () => {
  test("capture, draft and real Calendar destination in every demo", async ({ page }) => {
    await page.goto(HOME);
    for (const [mode, stage] of [
      ["image", "file"],
      ["highlight", "menu"],
      ["click", "region"],
    ]) {
      await page.locator(`[data-demo="${mode}"]`).click();
      await page.locator("#play-previews").click();
      await page.evaluate(() => globalThis.SnapCal.featureDemo.pause());
      await page.getByRole("button", { name: "Next demonstration step" }).click();
      await expect(page.locator(".feature-demo-stage")).toHaveAttribute("data-capture", stage);
      await page.getByRole("button", { name: "Next demonstration step" }).click();
      await expect(page.locator(".demo-form input")).toHaveCount(4);
      await page.getByRole("button", { name: "Next demonstration step" }).click();
      await expect(page.locator(".demo-calendar-link")).toHaveAttribute("href", /^https:\/\/calendar.google.com\//);
      await page.getByRole("button", { name: "Close demonstration" }).click();
    }
  });
  test("Skipping the card skips the editable draft and Pause freezes animation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(HOME);
    await page.evaluate(() => {
      globalThis.SnapCal.featureDemo.open("click");
      globalThis.SnapCal.featureDemo.pause();
    });
    expect(
      await page.locator(".feature-demo-stage").evaluate((stage) => stage.getAnimations({ subtree: true }).length)
    ).toBeGreaterThan(0);
    await page.getByLabel("Skip the card (Settings → After a capture)", { exact: true }).check();
    await page.evaluate(() => globalThis.SnapCal.featureDemo.pause());
    expect(
      await page
        .locator(".feature-demo-stage")
        .evaluate((stage) =>
          stage.getAnimations({ subtree: true }).every((animation) => animation.playState === "paused")
        )
    ).toBe(true);
    await page.getByRole("button", { name: "Next demonstration step" }).click();
    await page.getByRole("button", { name: "Next demonstration step" }).click();
    await expect(page.locator(".feature-demo-stage")).toHaveAttribute("data-capture", "calendar");
  });
});
test.describe("4. Google sign-in, sign-up and sign-out", () => {
  test("new-user setup is distinct from returning sign-in", async ({ page }) => {
    // New people sign up from My dashboard (the bar offers Sign in only); signing up opens setup.
    await page.goto(`${HOME}#planner`);
    await page.locator("#dashboard-signup-button").click();
    await expect(page.locator("#profile-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await signOut(page);
    await signIn(page);
    await expect(page.locator("#profile-dialog")).toBeHidden();
    await signOut(page);
    await expect(page.locator("#workspace-view")).toBeHidden();
  });
});
test.describe("5. Authentication cancellation", () => {
  test("cancelled consent restores sign-in without exposing data", async ({ page }) => {
    await page.goto(HOME);
    await page.evaluate(() => {
      window.__mock.cancel = true;
    });
    await page.locator("#app-sign-in").click();
    await expect(page.getByText("Google sign-in was cancelled.", { exact: true })).toBeVisible();
    await expect(page.locator("#app-sign-in")).toBeEnabled();
    await expect(page.locator("#workspace-view")).toBeHidden();
  });
});
test.describe("6. Dashboard access boundaries", () => {
  test("anonymous direct links and ordinary users cannot open admin", async ({ page }) => {
    await page.goto(HOME + "#planner");
    await expect(page.locator("#workspace-view")).toBeHidden();
    await page.goto("/src/dashboard/dashboard.html");
    await page.locator(".login-gate button").click();
    await expect(page.locator("#app")).toBeHidden();
    await expect(page.locator(".login-gate")).toContainText(/admin|authorized|access/i);
  });
});
test.describe("7. Planner, activity and record details", () => {
  test("layouts, drawer and filters are functional", async ({ page }) => {
    await page.goto(HOME);
    await signIn(page);
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.locator("#week-grid")).toBeHidden();
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    await expect(page.locator("#week-grid")).toBeVisible();
    await page.locator("#week-grid .day.today").click();
    expect(await page.locator("#week-grid .day.today .day-date").evaluate((node) => getComputedStyle(node).color)).toBe(
      "rgb(255, 255, 255)"
    );
    await clickTab(page, "activity");
    await page.locator(".history-row .peek-button").first().click();
    await expect(page.locator(".record-peek")).toBeVisible();
    await page.locator(".record-peek").getByRole("button", { name: "Close", exact: true }).click();
    await page.getByLabel("History view", { exact: true }).selectOption("upcoming");
    await page.getByRole("button", { name: "Save view", exact: true }).click();
    await expect(page.getByText("View saved on this device.", { exact: true })).toBeVisible();
    await noOverflow(page);
  });
});
test.describe("8. Account isolation and saved-view races", () => {
  test("account changes clear filters and discard unfinished saves", async ({ page }) => {
    await page.goto(HOME);
    await signIn(page);
    await clickTab(page, "activity");
    await page.getByLabel("History view", { exact: true }).selectOption("upcoming");
    await page.evaluate(() => {
      window.__mock.delaySave = true;
    });
    await page.getByRole("button", { name: "Save view", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__mock.releaseSave))).toBe(true);
    await page.evaluate(() => {
      window.__mock.user.id = "another-user";
      window.__mock.data.session.googleDashboardSession.user.id = "another-user";
      document.dispatchEvent(new CustomEvent("accountrecords", { detail: [] }));
      window.__mock.releaseSave();
    });
    await expect(page.getByLabel("History from date")).toHaveValue("");
    await expect(page.getByLabel("History view", { exact: true })).toHaveValue("all");
    await expect(page.locator('.saved-view-controls option[value="saved"]')).toHaveCount(0);
  });
});
test.describe("9. Text import, templates and calendar export", () => {
  test("unclear text asks for clarification without opening a locally guessed event", async ({ page }) => {
    await page.goto("/src/import/import.html#text");
    await page.locator("#text-input").fill("Hello the grass is green");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await expect(page.locator("#input-error")).toContainText("More details needed");
    await expect(page.locator("#snapcal-event-panel")).toHaveCount(0);
    await page.locator("#text-input").fill("Team meeting April 22 2027 2pm to 3pm");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Team meeting");
  });
  test("template persists and the real card exports ICS", async ({ page }) => {
    await page.goto("/src/import/import.html");
    await page.locator("#tab-text").click();
    await page.getByText("Templates", { exact: true }).click();
    await page.locator("#event-template").selectOption("Meeting");
    await expect(page.locator("#text-input")).toHaveValue(/Meeting/);
    await page.locator("#text-input").fill("Team review\nOctober 22, 2026 at 2pm to 3pm\nLocation: Studio 4");
    await page.locator("#save-template").click();
    await expect(page.locator("#template-status")).toContainText("Template saved");
    await page.getByRole("button", { name: "Extract details" }).click();
    await page.getByText("More actions", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Export .ics" })).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export .ics" }).click();
    expect((await downloaded).suggestedFilename()).toBe("event.ics");
    await noOverflow(page);
  });
});
test.describe("10. Opt-in wrong-read reporting", () => {
  test("no report can open without correction and explicit consent", async ({ page }) => {
    await page.goto("/src/import/import.html?practice=1");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await page.getByText("Report a wrong read", { exact: true }).click();
    const button = page.getByRole("button", { name: "Open GitHub report" });
    await expect(button).toBeDisabled();
    await page.getByLabel("What should the event say?", { exact: true }).fill("The title should be Team review");
    await expect(button).toBeDisabled();
    await page.getByLabel("I agree to share these details in a public GitHub report.").check();
    await expect(button).toBeEnabled();
    await page.getByLabel("Text to include in the report", { exact: true }).fill("Only this approved sample");
    await page.evaluate(() => {
      window.__reportUrl = "";
      window.open = (url) => {
        window.__reportUrl = url;
        return { opener: null };
      };
    });
    await button.click();
    const url = new URL(await page.evaluate(() => window.__reportUrl));
    expect(url.origin).toBe("https://github.com");
    expect(url.searchParams.get("body")).toContain("Only this approved sample");
    expect(url.searchParams.get("body")).not.toContain("Practice event");
  });

  test("Ctrl/Cmd+Enter while writing a report never adds the event", async ({ page }) => {
    await page.goto("/src/import/import.html?practice=1");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await page.getByText("Report a wrong read", { exact: true }).click();
    const correction = page.getByLabel("What should the event say?", { exact: true });
    await correction.fill("The title should be Team review");
    await page.evaluate(() => {
      window.__reportUrl = "";
      window.open = (url) => {
        window.__reportUrl = url;
        return { opener: null };
      };
    });
    const added = () =>
      page.evaluate(() => window.__mock.messages.filter((message) => message.type === "OPEN_CALENDAR").length);
    // Before consent: nothing happens, and the card (with what was typed) stays open.
    await correction.press("Control+Enter");
    await correction.press("Meta+Enter");
    expect(await added()).toBe(0);
    await expect(correction).toHaveValue("The title should be Team review");
    // With consent: the shortcut opens the report, and still adds nothing.
    await page.getByLabel("I agree to share these details in a public GitHub report.").check();
    await correction.press("Control+Enter");
    expect(await page.evaluate(() => window.__reportUrl)).toContain("https://github.com/");
    expect(await added()).toBe(0);
  });
});
test.describe("11. Getting started and practice onboarding", () => {
  test("Home's practice event leads to a real editable draft without saving", async ({ page }, testInfo) => {
    await page.goto("/src/personal/personal.html#overview");
    await expect(page.locator("#capture-shortcut")).toHaveText("Ctrl+Shift+4");
    await expect(page.locator("#practice-text")).toContainText("Practice event");
    await noOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("home.png"), fullPage: true });
    await page.getByRole("link", { name: "Try a practice event" }).click();
    await expect(page.getByLabel("Event details", { exact: true })).toHaveValue(/Practice event/);
    expect(await page.evaluate(() => window.__mock.messages.some((message) => message.type === "AI_EXTRACT"))).toBe(
      false
    );
    await expect(page.locator("#snapcal-event-panel")).toHaveCount(0);
    await expect(page.locator("#gcal-ai-loading, #snapcal-progress")).toHaveCount(0);
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add to Calendar", exact: true })).toBeVisible();
    expect(
      await page.evaluate(() =>
        window.__mock.messages.some((message) => ["ADD_EVENTS", "OPEN_CALENDAR"].includes(message.type))
      )
    ).toBe(false);
  });
});
test.describe("12. Popup drop validation", () => {
  test("invalid drop provides feedback instead of throwing", async ({ page }) => {
    await page.goto("/src/popup/popup.html");
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      document.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    });
    await expect(page.locator("#popup-message")).toBeVisible();
    await noOverflow(page);
  });
});
test.describe("13. Calendar settings", () => {
  test("connect, choose calendar and disconnect", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    await page.locator("#connect-button").click();
    await expect(page.locator("#connection-title")).toContainText("tester@example.com");
    await expect(page.locator("#calendar-select")).toBeVisible();
    await page.locator("#disconnect-button").click();
    await expect(page.locator("#connect-button")).toBeVisible();
    await noOverflow(page);
  });
});
test.describe("14. Admin tabs and menus", () => {
  test("authorized admin can navigate, load samples and open settings", async ({ page }) => {
    await page.goto("/src/dashboard/dashboard.html");
    await page.evaluate(() => {
      window.__mock.user.role = "admin";
    });
    await page.locator(".login-gate button").click();
    await expect(page.locator("#app")).toBeVisible();
    await page.locator("#more-button").click();
    await page.locator("#sample-button").click();
    for (const tab of ["calendar", "breakdown", "activity", "users", "overview"]) {
      await page.locator(`#tab-${tab}`).click();
      await expect(page.locator(`#panel-${tab}`)).toBeVisible();
      await noOverflow(page);
    }
    await page.locator("#account-button").click();
    await page.locator("#settings-button").click();
    await expect(page.locator("#settings-dialog")).toBeVisible();
  });
});
test.describe("15. Public site, privacy and bundled assets", () => {
  test("public pages load and every referenced image renders", async ({ page }) => {
    for (const path of ["/site/index.html", "/site/privacy.html", "/src/offscreen/ocr.html"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(
        await page
          .locator("img")
          .evaluateAll((images) =>
            images.filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.src)
          )
      ).toEqual([]);
      await noOverflow(page);
    }
  });
});
