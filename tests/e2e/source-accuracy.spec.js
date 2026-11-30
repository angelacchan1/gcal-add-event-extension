/* global chrome */
const { test, expect } = require("./fixtures");
const draft = (title, endTime = "15:00") => ({
  title,
  date: "2027-04-06",
  endDate: "2027-04-06",
  startTime: "14:00",
  endTime,
  allDay: false,
});
async function source(page, events, syllabus = false) {
  await page.goto("/src/import/import.html");
  await page.evaluate((events) => {
    const original = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async (message) =>
      message.type === "AI_EXTRACT" ? { ok: true, plan: { summary: "", questions: [], events } } : original(message);
  }, events);
  await page.locator(syllabus ? "#tab-syllabus" : "#tab-text").click();
  await page.locator(syllabus ? "#syllabus-text" : "#text-input").fill("Class April 6, 2027 2pm with the design team");
  await page.getByRole("button", { name: "Extract details", exact: true }).click();
}
test("syllabus edits update the list and subsequent export", async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("DOMContentLoaded", () => {
      window.SnapCal.calendarUrl.withDefaultEnd = (event) => event;
    });
  });
  await source(page, [draft("Original class", "")], true);
  await page.getByRole("button", { name: "Set end time", exact: true }).click();
  const card = page.locator("#snapcal-event-panel");
  await card.getByLabel("Title", { exact: true }).fill("Updated class");
  await card.getByLabel("Start date", { exact: true }).fill("2027-05-04");
  await card.getByLabel("End time", { exact: true }).fill("15:30");
  await card.getByRole("button", { name: "Add to Calendar", exact: true }).click();
  await expect(page.locator("#syllabus-review")).toBeVisible();
  await expect(page.locator(".item-title")).toHaveValue("Updated class");
  await expect(page.locator("#timeline")).toContainText("May 2027");
  await page.getByRole("checkbox", { name: "Add Updated class", exact: true }).check();
  const downloading = page.waitForEvent("download");
  await page.locator("#syllabus-ics").click();
  const stream = await (await downloading).createReadStream();
  let calendar = "";
  for await (const chunk of stream) calendar += chunk.toString();
  expect(calendar).toContain("SUMMARY:Updated class");
  expect(calendar).toContain("20270504");
  expect(calendar).not.toContain("SUMMARY:Original class");
});
test("ordinary Add all retries only the events not opened before a failure", async ({ page }) => {
  await source(page, [draft("Class one"), draft("Class two"), draft("Class three")]);
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage;
    window.__opened = [];
    let fail = true;
    chrome.runtime.sendMessage = async (message) => {
      if (message.type !== "OPEN_CALENDAR") return original(message);
      if (window.__opened.length === 1 && fail) {
        fail = false;
        return { ok: false, error: "Simulated open failure" };
      }
      window.__opened.push(message.event.title);
      return { ok: true };
    };
  });
  await page.getByRole("button", { name: "Open all 3 in Calendar", exact: true }).click();
  await expect(page.locator("#snapcal-event-panel")).toContainText("Simulated open failure");
  await page.getByRole("button", { name: "Open all 2 in Calendar", exact: true }).click();
  await expect(page.locator("#snapcal-event-panel")).toHaveCount(0);
  expect(await page.evaluate(() => window.__opened)).toEqual(["Class one", "Class two", "Class three"]);
});
for (const method of ["image", "screenshot", "syllabus", "calendar-file"]) {
  test(`resumed ${method} draft retains its capture method`, async ({ page }) => {
    await page.goto("/src/import/import.html");
    await page.evaluate(
      async ({ method, event }) => {
        await chrome.runtime.sendMessage({ type: "DRAFT_SAVE", id: "method-draft", events: [event], source: method });
      },
      { method, event: draft("Recovered class") }
    );
    await page.goto("/src/import/import.html?draft=method-draft");
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Recovered class");
    await page.getByRole("button", { name: "Add to Calendar", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => window.__mock.messages.find((m) => m.type === "OPEN_CALENDAR")?.source))
      .toBe(method);
  });
}
test("a calendar file is attributed to its own import method", async ({ page }) => {
  await page.goto("/src/import/import.html#ics");
  await page.locator("#ics-input").setInputFiles({
    name: "class.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:class-example\r\nSUMMARY:Imported class\r\nDTSTART:20270406T140000Z\r\nDTEND:20270406T150000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    ),
  });
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Imported class");
  await page.getByRole("button", { name: "Add to Calendar", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__mock.messages.find((m) => m.type === "OPEN_CALENDAR")?.source))
    .toBe("calendar-file");
});

test("a late syllabus response cannot replace a newer extraction", async ({ page }) => {
  await page.goto("/src/import/import.html#syllabus");
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage;
    window.__pending = [];
    chrome.runtime.sendMessage = (message) =>
      message.type === "AI_EXTRACT" ? new Promise((resolve) => window.__pending.push(resolve)) : original(message);
  });
  for (const [index, text] of ["First schedule April 6 2027", "New schedule May 4 2027"].entries()) {
    await page.locator("#syllabus-text").fill(text);
    await page.locator("#syllabus-text-form").evaluate((form) => form.requestSubmit());
    await expect.poll(() => page.evaluate(() => window.__pending.length)).toBe(index + 1);
  }
  await page.evaluate(() =>
    window.__pending[1]({
      ok: true,
      plan: { questions: [], events: [{ title: "New schedule", date: "2027-05-04", allDay: true }] },
    })
  );
  await expect(page.locator(".item-title")).toHaveValue("New schedule");
  await page.evaluate(() =>
    window.__pending[0]({
      ok: true,
      plan: { questions: [], events: [{ title: "Old schedule", date: "2027-04-06", allDay: true }] },
    })
  );
  await expect(page.locator("#syllabus-status")).toContainText("1 date");
  await expect(page.locator(".item-title")).toHaveValue("New schedule");
});

for (const batch of [false, true]) {
  test(`retry after travel-tab failure preserves ${batch ? "batch" : "single-event"} progress`, async ({ page }) => {
    await source(page, [
      { ...draft("Office visit"), location: "400 Main St" },
      ...(batch ? [draft("Next meeting")] : []),
    ]);
    await page.evaluate(() => {
      const original = chrome.runtime.sendMessage;
      window.__opens = [];
      let fail = true;
      chrome.runtime.sendMessage = async (message) => {
        if (message.type !== "OPEN_CALENDAR") return original(message);
        if (message.kind === "travel" && fail) {
          fail = false;
          return { ok: false, error: "Travel tab failed" };
        }
        window.__opens.push(message.kind);
        return { ok: true };
      };
    });
    await page.getByLabel("Leave 15 min early", { exact: true }).check();
    await page.getByRole("button", { name: batch ? "Open all 2 in Calendar" : "Add to Calendar", exact: true }).click();
    await expect(page.locator("#snapcal-event-panel")).toContainText("Travel tab failed");
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const result = await chrome.runtime.sendMessage({ type: "RECOVERY_LIST" });
          return result.drafts.some((entry) => entry.events.some((event) => event.openedCalendarUrl));
        })
      )
      .toBe(true);
    await page.getByRole("button", { name: batch ? "Open all 2 in Calendar" : "Add to Calendar", exact: true }).click();
    await expect(page.locator("#snapcal-event-panel")).toHaveCount(0);
    expect(await page.evaluate(() => window.__opens)).toEqual(
      batch ? ["event", "travel", "event"] : ["event", "travel"]
    );
  });
}
