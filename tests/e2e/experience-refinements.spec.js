const { test, expect, signIn, noOverflow } = require("./fixtures");
async function savedEvent(page) {
  await page.clock.setFixedTime(new Date("2026-10-20T12:00:00-04:00"));
  await page.goto("/src/personal/personal.html#overview");
  await signIn(page);
  await page.evaluate(async () => {
    await window.__mock.recovery.receipt({
      id: "move-receipt",
      mode: "saved",
      email: "tester@example.com",
      created: [{ id: "event-one", calendarId: "primary", label: "Design review" }],
      events: [
        {
          title: "Design review",
          date: "2026-10-22",
          endDate: "2026-10-23",
          startTime: "14:00",
          endTime: "15:00",
          category: "work",
        },
      ],
    });
    window.__liveMove = {
      summary: "Design review",
      etag: '"v1"',
      start: { dateTime: "2026-10-22T14:00:00Z", timeZone: "UTC" },
      end: { dateTime: "2026-10-23T15:00:00Z", timeZone: "UTC" },
      location: "Studio 4",
      description: "Keep my notes",
    };
    window.__moves = [];
    const send = window.chrome.runtime.sendMessage.bind(window.chrome.runtime);
    window.chrome.runtime.sendMessage = async (message) => {
      if (message.type === "EVENT_LOAD") return { ok: true, event: structuredClone(window.__liveMove) };
      if (message.type === "EVENT_UPDATE") {
        if (window.__rejectMove) return { ok: false, error: "Calendar changed. Reload before moving." };
        if (message.etag !== window.__liveMove.etag) return { ok: false, error: "Concurrent change" };
        window.__moves.push(message);
        const e = message.event;
        window.__liveMove = {
          ...window.__liveMove,
          etag: `"v${window.__moves.length + 1}"`,
          start: { dateTime: `${e.date}T${e.startTime}:00Z`, timeZone: e.timeZone },
          end: { dateTime: `${e.endDate}T${e.endTime}:00Z`, timeZone: e.timeZone },
        };
        return { ok: true, event: structuredClone(window.__liveMove) };
      }
      return send(message);
    };
  });
  await page.getByRole("button", { name: "Refresh saved events" }).click();
  await expect(page.locator(".saved-event-tile")).toHaveCount(1);
}

test("saved event date moves preserve duration and metadata, and Undo updates the same event", async ({ page }) => {
  await savedEvent(page);
  await page.getByLabel("New date for Design review").fill("2026-10-23");
  await page.getByRole("button", { name: "Move event", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo move" })).toBeVisible();
  expect(await page.evaluate(() => window.__moves[0].event)).toMatchObject({
    date: "2026-10-23",
    endDate: "2026-10-24",
    startTime: "14:00",
    endTime: "15:00",
    location: "Studio 4",
    details: "Keep my notes",
  });
  await page.getByRole("button", { name: "Undo move" }).click();
  await expect(page.locator(".saved-calendar-events")).toContainText("Move undone.");
  expect(await page.evaluate(() => window.__moves[1])).toMatchObject({
    id: "event-one",
    receiptId: "move-receipt",
    event: { date: "2026-10-22", endDate: "2026-10-23" },
  });
  await noOverflow(page);
});

test("dragging highlights a calendar day and moves only after drop", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "Touch users use the date controls tested above.");
  await savedEvent(page);
  const day = page.locator('#week-grid [data-day="2026-10-23"]');
  await page.locator(".saved-event-tile").dragTo(day);
  await expect(page.locator(".saved-calendar-events")).toContainText("Moved “Design review” to 2026-10-23.");
  expect(await page.evaluate(() => window.__moves.length)).toBe(1);
});

test("failed moves preserve the event and offer no false Undo", async ({ page }) => {
  await savedEvent(page);
  await page.evaluate(() => (window.__rejectMove = true));
  await page.getByLabel("New date for Design review").fill("2026-10-23");
  await page.getByRole("button", { name: "Move event", exact: true }).click();
  await expect(page.locator(".saved-calendar-events")).toContainText("Calendar changed.");
  await expect(page.getByRole("button", { name: "Undo move" })).toBeHidden();
  await expect(page.locator(".saved-event-meta")).toContainText("2026-10-22");
});

test("image comparison exposes original and prepared images with an accessible slider", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.locator("#file-input").setInputFiles(require.resolve("../../site/assets/demo-image.webp"));
  await expect(page.locator(".comparison-control")).toBeVisible();
  const range = page.getByRole("slider", { name: "Original image visible percentage" });
  await range.focus();
  await range.press("ArrowRight");
  await expect(range).toHaveAttribute("aria-valuetext", "51% original");
  await expect(page.locator(".comparison-original")).toHaveAttribute("src", /^data:image\//);
  await expect(page.locator("#read-prepared")).toBeEnabled();
  await noOverflow(page);
});

test("details restore the source row, and the sticky bar keeps its height while scrolling", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  await signIn(page);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  const opener = page.locator(".history-row .peek-button").first();
  await opener.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await opener.click();
  await expect(page.getByRole("dialog", { name: "Capture details" })).toBeVisible();
  await expect(page.locator(".peek-context")).toContainText("2026-10-22");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(2);
  const height = await page.locator(".app-nav").evaluate((el) => el.getBoundingClientRect().height);
  await page.evaluate(() => scrollTo(0, 500));
  await expect(page.locator(".app-nav")).toHaveClass(/is-scrolled/);
  expect(await page.locator(".app-nav").evaluate((el) => el.getBoundingClientRect().height)).toBe(height);
});

test("Undo refuses a Calendar event changed after the move", async ({ page }) => {
  await savedEvent(page);
  await page.getByLabel("New date for Design review").fill("2026-10-23");
  await page.getByRole("button", { name: "Move event", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo move" })).toBeVisible();
  await page.evaluate(() => (window.__liveMove.etag = '"external-edit"'));
  await page.getByRole("button", { name: "Undo move" }).click();
  await expect(page.locator(".saved-calendar-events")).toContainText("This event changed again.");
  expect(await page.evaluate(() => window.__moves.length)).toBe(1);
});

test("saved event details work by tap and signing out clears private cards", async ({ page }) => {
  await savedEvent(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const tile = page.locator(".saved-event-tile");
  await tile.focus();
  await expect(tile.locator(".saved-event-preview")).toContainText("Studio 4");
  await tile.press("Escape");
  await expect(tile.locator(".saved-event-preview")).toBeHidden();
  await page.evaluate(() => document.querySelector(".saved-event-tile button").click());
  await expect(tile.locator(".saved-event-preview")).toBeVisible();
  await page.locator("#app-account-button").click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.locator(".saved-event-tile")).toHaveCount(0);
});

test("loading placeholders disappear when dashboard data arrives", async ({ page }) => {
  await page.goto("/src/personal/personal.html#overview");
  await page.evaluate(() => {
    const api = window.SnapCal.googleAuth.api;
    window.SnapCal.googleAuth.api = (path) =>
      path === "/v1/me/events"
        ? new Promise((resolve) => (window.__finishDashboardLoad = () => resolve([])))
        : api(path);
  });
  await signIn(page);
  await expect(page.locator(".dashboard-loading")).toBeVisible();
  await expect(page.locator("#workspace-view")).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => window.__finishDashboardLoad());
  await expect(page.locator(".dashboard-loading")).toBeHidden();
  await expect(page.locator("#workspace-view")).toHaveAttribute("aria-busy", "false");
});

test("a pending move cannot reveal private cards after signing out", async ({ page }) => {
  await savedEvent(page);
  await page.evaluate(() => {
    const send = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) => {
      const result = await send(message);
      return message.type === "EVENT_UPDATE"
        ? new Promise((resolve) => (window.__finishLateMove = () => resolve(result)))
        : result;
    };
  });
  await page.getByLabel("New date for Design review").fill("2026-10-23");
  await page.getByRole("button", { name: "Move event", exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__finishLateMove)).toBe("function");
  await page.locator("#app-account-button").click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.evaluate(() => window.__finishLateMove());
  await expect(page.locator(".saved-event-tile")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo move" })).toBeHidden();
});
