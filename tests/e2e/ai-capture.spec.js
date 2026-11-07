const { test, expect } = require("./fixtures");
async function setup(page, fail = false) {
  await page.goto("/src/import/import.html#text");
  await page.evaluate((fail) => {
    window.__cloudCalls = [];
    const original = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) => {
      if (message.type !== "AI_EXTRACT") return original(message);
      window.__cloudCalls.push(message);
      return fail
        ? { ok: false, error: "Gemini unavailable" }
        : {
            ok: true,
            plan: {
              summary: "One event",
              questions: [],
              events: [
                {
                  title: "Harry Styles: Together, Together",
                  date: "2027-04-02",
                  endDate: "2027-04-02",
                  startTime: "19:45",
                  endTime: "20:45",
                  timeZone: "America/Phoenix",
                  location: "Glendale",
                  details: "",
                  allDay: false,
                },
              ],
            },
          };
    };
    window.__captureOutcome = null;
    window.SnapCal.calendarActions.parseText("PMFri7:45 PMOpen additional information forGlendale").then(
      (events) => (window.__captureOutcome = events),
      (error) => (window.__captureOutcome = error.message)
    );
  }, fail);
}
test("Gemini extraction starts immediately without an approval dialog", async ({ page }) => {
  await setup(page);
  await expect(page.getByRole("dialog", { name: "Extract with Gemini" })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.__captureOutcome?.[0]?.title))
    .toBe("Harry Styles: Together, Together");
  expect(await page.evaluate(() => window.__cloudCalls.length)).toBe(1);
});
test("simultaneous identical extractions share one model request", async ({ page }) => {
  await setup(page);
  await expect.poll(() => page.evaluate(() => Array.isArray(window.__captureOutcome))).toBe(true);
  const calls = await page.evaluate(async () => {
    window.__cloudCalls = [];
    await Promise.all([
      window.SnapCal.calendarActions.parseText("A new source with the same event"),
      window.SnapCal.calendarActions.parseText("A new source with the same event"),
    ]);
    return window.__cloudCalls.length;
  });
  expect(calls).toBe(1);
});
test("a failed Gemini capture is read on this computer instead, and the card says so", async ({ page }) => {
  await setup(page, true);
  await expect.poll(() => page.evaluate(() => Array.isArray(window.__captureOutcome))).toBe(true);
  const outcome = await page.evaluate(() => window.__captureOutcome);
  expect(outcome.some((event) => event.aiExtracted)).toBe(false);
  expect(outcome[0].checks.map((check) => check.message)).toContain(
    "Gemini wasn't available, so this was read on this computer. Check the details."
  );
});

test("without AI access, captures are read on this computer and nothing is sent", async ({ page }) => {
  await page.goto("/src/import/import.html#text");
  const result = await page.evaluate(async () => {
    window.__aiAvailable = false;
    const sent = [];
    const original = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) => {
      sent.push(message.type);
      return original(message);
    };
    const events = await window.SnapCal.calendarActions.parseText("Team meeting April 22, 2027 at 2 PM");
    return { sent, events };
  });
  expect(result.sent).not.toContain("AI_EXTRACT");
  expect(result.events[0].title).toMatch(/Team meeting/);
  expect(result.events[0].endTime).toBe("15:00");
  expect(result.events[0].checks.map((check) => check.message)).toEqual([
    "No end time was given, so it's set to 1 hour.",
  ]);
});

test("Gemini loading stays visible during scrolling and disappears after failure", async ({ page }) => {
  await setup(page);
  await expect.poll(() => page.evaluate(() => Array.isArray(window.__captureOutcome))).toBe(true);
  await page.evaluate(() => {
    const original = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) =>
      message.type === "AI_EXTRACT"
        ? new Promise((resolve) => (window.__finishExtraction = resolve))
        : original(message);
    window.SnapCal.calendarActions.parseText("Another event awaiting extraction").catch(() => {});
  });
  await expect(page.locator("#gcal-ai-loading")).toBeAttached();
  await expect(page.getByRole("status").filter({ hasText: "Extracting details with Gemini" })).toBeVisible();
  const status = page.getByRole("status").filter({ hasText: "Extracting details with Gemini" });
  const box = await status.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(80);
  expect(box.width).toBeGreaterThan(300);
  await page.evaluate(() => window.scrollTo(0, 1000));
  await expect(page.getByRole("status").filter({ hasText: "Extracting details with Gemini" })).toBeVisible();
  await page.evaluate(() => window.__finishExtraction({ ok: false, error: "Unavailable" }));
  await expect(page.locator("#gcal-ai-loading")).toHaveCount(0);
});

test("webpage capture uses the prominent progress panel", async ({ page }, testInfo) => {
  await page.goto("/src/import/import.html");
  await page.addScriptTag({ url: "/src/content/progress.js" });
  await page.evaluate(() =>
    window.SnapCal.progress.showProgress("Extracting details with Gemini…", { loading: true, prominent: true })
  );
  const panel = page.locator("#snapcal-progress .pill");
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(80);
  expect(box.y).toBeGreaterThanOrEqual(80);
  await page.screenshot({ path: `/tmp/gcal-loading-${testInfo.project.name}.png` });
});
