const { test, expect } = require("./fixtures");

/** Answers Gemini requests on this page with `events` (other messages go to the usual stand-in). */
async function geminiReturns(page, events) {
  await page.evaluate((events) => {
    const original = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) =>
      message.type === "AI_EXTRACT" ? { ok: true, plan: { summary: "", questions: [], events } } : original(message);
  }, events);
}

test("a syllabus date without an end time uses a labeled one-hour default", async ({ page }) => {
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
  await page.getByRole("button", { name: "Extract details" }).click();
  await expect(page.locator("#syllabus-status")).toContainText("Gemini proposed 1 date.");
  await expect(page.locator("#syllabus-review")).toBeVisible();
  await expect(page.locator("#syllabus-review")).toContainText("8:30");
  const stored = await page.evaluate(() => window.SnapCal.calendarActions.readWithGemini("Midterm Oct 14 2027 7:30pm"));
  expect(stored.events[0].endTime).toBe("20:30");
  expect(stored.events[0].checks[0].message).toContain("one-hour default");
  await page.locator(".schedule-options > summary").click();
  const controls = page.locator(".schedule-option-group");
  await expect(controls).toHaveCount(3);
  for (const group of await controls.all()) {
    const label = await group.locator("label").boundingBox();
    const field = await group.locator("select, textarea").boundingBox();
    expect(field.y).toBeGreaterThan(label.y + label.height);
    expect(field.height).toBeGreaterThanOrEqual(44);
    expect(await group.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await page.locator("#holiday-dates").fill("2027-11-25, 2027-11-26");
  await page.locator("#class-schedule").fill("Lecture, Tuesdays 2pm to 3pm, October 1 to December 1, 2027");
  await expect(page.locator("#review-class")).toBeVisible();
  await expect(page.locator("#syllabus-review")).toContainText("1-hour default");
});

for (const source of ["text", "pdf"]) {
  test(`a 40-event syllabus from ${source} keeps every Gemini event through review and export`, async ({ page }) => {
    await page.goto("/src/import/import.html");
    const events = Array.from({ length: 40 }, (_, index) => {
      const date = new Date(Date.UTC(2027, 0, index + 1)).toISOString().slice(0, 10);
      return {
        title: `Quiz ${index + 1}`,
        date,
        endDate: date,
        startTime: "",
        endTime: "",
        allDay: true,
        details: `Assignment ${index + 1}`,
      };
    });
    await geminiReturns(page, events);
    await page.locator("#tab-syllabus").click();
    if (source === "text") {
      await page.locator("#syllabus-text").fill(events.map((event) => `${event.title} ${event.date}`).join("\n"));
      await page.getByRole("button", { name: "Extract details", exact: true }).click();
    } else {
      await page.locator("#syllabus-file").setInputFiles({
        name: "semester.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4\nSemester source\n%%EOF"),
      });
    }
    await expect(page.locator("#syllabus-status")).toContainText("40 dates");
    await expect(page.locator(".timeline-item")).toHaveCount(40);
    await expect(page.locator(".item-title").last()).toHaveValue("Quiz 40");
    const downloading = page.waitForEvent("download");
    await page.locator("#syllabus-ics").click();
    const download = await downloading;
    const stream = await download.createReadStream();
    let calendar = "";
    for await (const chunk of stream) calendar += chunk.toString();
    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(40);
    expect(calendar).toContain("Quiz 40");
    await page.evaluate(() => {
      window.__openedSyllabusEvents = [];
      const original = window.chrome.runtime.sendMessage;
      window.chrome.runtime.sendMessage = async (message) => {
        if (message.type === "OPEN_CALENDAR") {
          window.__openedSyllabusEvents.push(message.event.title);
          return { ok: true };
        }
        return original(message);
      };
    });
    await expect(page.locator("#syllabus-tabs")).toHaveText("Open next 8 in Google Calendar");
    await page.locator("#syllabus-tabs").click();
    await expect(page.locator("#syllabus-count")).toContainText("32 picked");
    await expect(page.locator(".timeline-item")).toHaveCount(40);
    await page.locator("#syllabus-tabs").click();
    await expect(page.locator("#syllabus-count")).toContainText("24 picked");
    const opened = await page.evaluate(() => window.__openedSyllabusEvents);
    expect(opened).toHaveLength(16);
    expect(new Set(opened).size).toBe(16);
  });
}

test("an incomplete Gemini proposal is rejected without silently dropping an event", async ({ page }) => {
  await page.goto("/src/import/import.html#text");
  await geminiReturns(page, [
    { title: "Review", date: "2027-04-22", startTime: "14:00", endTime: "15:00", allDay: false },
    { title: "", date: "" },
  ]);
  const result = await page.evaluate(() =>
    window.SnapCal.calendarActions.parseText("Two events").then(
      () => "unexpected success",
      (error) => error.message
    )
  );
  expect(result).toContain("every title and date");
});

test("repeating class review accepts dated Gemini meetings and excludes holidays", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await geminiReturns(page, [
    { title: "Class", date: "2027-04-06", endDate: "2027-04-06", startTime: "14:00", endTime: "15:00", allDay: false },
  ]);
  await page.locator("#tab-syllabus").click();
  await page.locator("#syllabus-text").fill("Class April 6, 2027, 2–3pm");
  await page.getByRole("button", { name: "Extract details", exact: true }).click();
  await page.locator(".schedule-options > summary").click();
  await page.locator("#class-schedule").fill("Class every Tuesday 2–3pm, April 6 to April 20, 2027");
  await page.locator("#holiday-dates").fill("2027-04-13");
  await geminiReturns(
    page,
    [6, 13, 20].map((day) => ({
      title: "Class",
      date: `2027-04-${String(day).padStart(2, "0")}`,
      startTime: "14:00",
      endTime: "15:00",
      timeZone: "America/New_York",
      allDay: false,
    }))
  );
  await page.locator("#review-class").click();
  await expect(page.locator("#snapcal-event-panel").getByLabel("Title", { exact: true })).toHaveValue("Class");
  await expect(page.locator("#snapcal-event-panel")).toContainText("Event 1 of 2");
  await expect(page.getByLabel("Start date", { exact: true })).toHaveValue("2027-04-06");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__mock.messages
            .filter((message) => message.type === "DRAFT_SAVE" && message.events.length === 2)
            .at(-1)?.source
      )
    )
    .toBe("syllabus");
});

test("partial Calendar tab failure retries only events not yet opened", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await geminiReturns(
    page,
    Array.from({ length: 10 }, (_, i) => ({
      title: `Class ${i + 1}`,
      date: "2027-04-06",
      startTime: "14:00",
      endTime: "15:00",
      allDay: false,
    }))
  );
  await page.locator("#tab-syllabus").click();
  await page.locator("#syllabus-text").fill("Classes April 6 2027 2–3pm");
  await page.getByRole("button", { name: "Extract details", exact: true }).click();
  await page.evaluate(() => {
    const original = window.chrome.runtime.sendMessage;
    window.__openedClasses = [];
    let fail = true;
    window.chrome.runtime.sendMessage = async (message) => {
      if (message.type !== "OPEN_CALENDAR") return original(message);
      if (window.__openedClasses.length === 2 && fail) {
        fail = false;
        return { ok: false, error: "Temporary opening failure" };
      }
      window.__openedClasses.push(message.event.title);
      return { ok: true };
    };
  });
  await page.locator("#syllabus-tabs").click();
  await expect(page.locator("#syllabus-count")).toContainText("8 picked");
  await page.locator("#syllabus-tabs").click();
  await expect(page.locator("#syllabus-review")).toBeHidden();
  const opened = await page.evaluate(() => window.__openedClasses);
  expect(opened).toHaveLength(10);
  expect(new Set(opened).size).toBe(10);
});

test("without Gemini, a pasted syllabus is read on this computer instead of failing", async ({ page }) => {
  await page.goto("/src/import/import.html");
  await page.evaluate(() => {
    window.__aiAvailable = false;
  });
  await page.locator("#tab-syllabus").click();
  await page.locator("#syllabus-text").fill("CS 2110\nMidterm Oct 14 2027 7:30pm\nFinal exam Dec 12 2027 9am");
  await page.getByRole("button", { name: "Extract details" }).click();
  await expect(page.locator("#syllabus-status")).toContainText("Found 2 dates.");
  await expect(page.locator("#syllabus-review")).toBeVisible();
  await expect(page.locator("#course-input")).toHaveValue("CS 2110");
  expect(await page.evaluate(() => window.__mock.messages.some((message) => message.type === "AI_EXTRACT"))).toBe(
    false
  );
});
