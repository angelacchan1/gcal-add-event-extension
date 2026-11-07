const { test, expect } = require("./fixtures");

/** Answers Gemini requests on this page with `events` (other messages go to the usual stand-in). */
async function geminiReturns(page, events) {
  await page.evaluate((events) => {
    const original = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) =>
      message.type === "AI_EXTRACT" ? { ok: true, plan: { summary: "", questions: [], events } } : original(message);
  }, events);
}

test("a syllabus date Gemini read without an end time is listed with the default length", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await geminiReturns(page, [
    {
      title: "Midterm",
      date: "2027-10-14",
      endDate: "2027-10-14",
      startTime: "19:30",
      endTime: "",
      allDay: false,
      timeZone: "",
      location: "",
      details: "",
    },
  ]);
  await page.locator("#tab-syllabus").click();
  await page.locator("#syllabus-text").fill("Midterm Oct 14 2027 7:30pm");
  await page.getByRole("button", { name: "Find every date" }).click();
  await expect(page.locator("#syllabus-status")).toContainText("Gemini proposed 1 date.");
  await expect(page.locator("#syllabus-review")).toBeVisible();
  await expect(page.locator("#syllabus-review")).toContainText("8:30");
});

test("a schedule longer than Gemini can answer is read on this computer, without asking Gemini", async ({ page }) => {
  await page.goto("/src/import/import.html");
  const schedule = Array.from({ length: 24 }, (_, day) => `Quiz ${day + 1} Oct ${day + 1} 2027`).join("\n");
  await page.locator("#tab-syllabus").click();
  await page.locator("#syllabus-text").fill(schedule);
  await page.getByRole("button", { name: "Find every date" }).click();
  await expect(page.locator("#syllabus-status")).toContainText("Found 24 dates.");
  await expect(page.locator("#syllabus-review")).toBeVisible();
  expect(await page.evaluate(() => window.__mock.messages.some((message) => message.type === "AI_EXTRACT"))).toBe(
    false
  );
});

test("Gemini events without a title or date are left out, and the rest are kept", async ({ page }) => {
  await page.goto("/src/import/import.html#text");
  await geminiReturns(page, [
    { title: "Design review", date: "2027-04-22", startTime: "14:00", endTime: "15:00", allDay: false },
    { title: "", date: "2027-04-23", startTime: "", endTime: "", allDay: true },
  ]);
  const events = await page.evaluate(() =>
    window.SnapCal.calendarActions.parseText("Design review April 22 2027 2-3pm, and something on the 23rd")
  );
  expect(events.map((event) => event.title)).toEqual(["Design review"]);
  expect(events[0].checks.map((check) => check.message)).toContain("Gemini left out 1 without a title or date.");
});
