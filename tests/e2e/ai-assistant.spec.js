const { test, expect, noOverflow } = require("./fixtures");
async function openAssistant(page) {
  await page.goto("/src/import/import.html?assistant=widget#ai");
  await expect(page.locator("#tab-ai")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Sign in for AI" }).click();
  await expect(page.getByRole("button", { name: "Sign in for AI" })).toBeHidden();
  await page.evaluate(() => {
    window.__aiCalls = [];
    const send = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = async (message) => {
      if (message.type === "AUTH_SIGN_OUT") {
        await window.SnapCal.googleAuth.signOut();
        return { ok: true };
      }
      return send(message);
    };
    const api = window.SnapCal.googleAuth.api;
    window.SnapCal.googleAuth.api = async (path, init) => {
      if (path !== "/v1/ai/plan") return api(path, init);
      window.__aiCalls.push(JSON.parse(init.body));
      if (window.__aiPending) return new Promise((resolve) => (window.__finishAi = () => resolve(window.__aiPlan)));
      if (window.__aiFail) throw new Error("AI is temporarily unavailable. Local import is still available.");
      return window.__aiPlan;
    };
    window.__aiPlan = {
      summary: "One event found. Verify its details.",
      questions: [],
      events: [
        {
          title: "Design review",
          date: "2027-04-22",
          endDate: "2027-04-22",
          startTime: "14:00",
          endTime: "15:00",
          allDay: false,
          timeZone: "UTC",
          location: "Studio 4",
          details: "Review the design.",
        },
      ],
    };
  });
}
async function compose(page) {
  await page.getByLabel("What would you like to plan?").fill("Design review on April 22, 2027, 2–3pm at Studio 4");
}
test("AI uses saved date, duration and time-zone preferences", async ({ page }) => {
  await openAssistant(page);
  await page.evaluate(async () => {
    await window.chrome.storage.local.set({
      localePreferences: { dateOrder: "day-first", duration: 45, timeZone: "Pacific/Kiritimati" },
    });
  });
  await compose(page);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.locator(".ai-event")).toContainText("Design review");
  const sent = await page.evaluate(() => window.__aiCalls[0]);
  expect(sent.dateOrder).toBe("day-first");
  expect(sent.duration).toBe(45);
  expect(sent.timeZone).toBe("Pacific/Kiritimati");
  const today = await page.evaluate(() => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Pacific/Kiritimati",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const part = (type) => parts.find((p) => p.type === type).value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  });
  expect(sent.today).toBe(today);
});
test("AI generates without approval and opens editable review cards without saving", async ({ page }) => {
  await openAssistant(page);
  await page.getByLabel("What would you like to plan?").fill("Design review on April 22, 2027, 2–3pm");
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.locator("#ai-consent")).toHaveCount(0);
  await expect(page.locator(".ai-event")).toContainText("Design review");
  await expect(page.locator(".ai-eyebrow").last()).toContainText("NOTHING SAVED");
  await noOverflow(page);
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Design review");
  await expect(page.getByText(/AI suggestion:/)).toHaveCount(0);
  expect(
    await page.evaluate(() => window.__mock.messages.some((m) => ["ADD_EVENTS", "OPEN_CALENDAR"].includes(m.type)))
  ).toBe(false);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".workspace")).toHaveClass(/ai-active/);
});
test("source edits and cancellation discard stale AI responses", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(() => (window.__aiPending = true));
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.evaluate(() => window.__finishAi());
  await expect(page.locator(".ai-results")).toBeHidden();
  await expect(page.getByLabel("What would you like to plan?")).not.toHaveValue("");
  await expect(page.getByRole("button", { name: "Generate proposal" })).toBeEnabled();
});
test("AI failures preserve the source and offer no automatic local import", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(() => (window.__aiFail = true));
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.locator(".ai-error")).toContainText("temporarily unavailable");
  await expect(page.getByLabel("What would you like to plan?")).toHaveValue(/Design review/);
  await expect(page.getByRole("button", { name: "Use local import instead" })).toHaveCount(0);
});
test("AI displays clarification questions and never executes model markup", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(
    () =>
      (window.__aiPlan = { summary: "<script>alert(1)</script>", questions: ["Which year is the exam?"], events: [] })
  );
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.locator(".ai-questions")).toContainText("Which year");
  await expect(page.locator(".ai-summary")).toHaveText("<script>alert(1)</script>");
  await expect(page.locator(".ai-results script")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Review \d/ })).toHaveCount(0);
});
test("file text is read locally before the user generates a proposal", async ({ page }) => {
  await openAssistant(page);
  await page.getByText("More options", { exact: true }).click();
  await page.getByText("Attach a PDF, image, or text file", { exact: true }).click();
  await page.locator("#ai-file").setInputFiles({
    name: "event.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Design review April 22 2027 2pm"),
  });
  await expect(page.locator("#ai-source")).toHaveValue("Design review April 22 2027 2pm");
  await expect(page.locator("#ai-consent")).toHaveCount(0);
  expect(await page.evaluate(() => window.__aiCalls.length)).toBe(0);
  await noOverflow(page);
});
test("sign-out clears private text and discards pending proposals", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(() => (window.__aiPending = true));
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__finishAi)).toBe("function");
  await page.evaluate(() => window.SnapCal.googleAuth.signOut());
  await page.evaluate(() => window.__finishAi());
  await expect(page.locator("#ai-source")).toHaveValue("");
  await expect(page.locator(".ai-results")).toBeHidden();
});

test("AI prevents duplicate generation and source edits discard stale responses", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await openAssistant(page);
  await compose(page);
  await page.evaluate(() => (window.__aiPending = true));
  await page.evaluate(() => {
    const form = document.querySelector(".ai-composer");
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => window.__aiCalls.length)).toBe(1);
  await page.getByLabel("What would you like to plan?").fill("Changed request with a different date");
  await expect(page.locator("#ai-consent")).toHaveCount(0);
  await page.evaluate(() => window.__finishAi());
  await expect(page.locator(".ai-results")).toBeHidden();
  await noOverflow(page);
});

test("a proposal keeps events with warnings for review and leaves out only ones without a date", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(
    () =>
      (window.__aiPlan = {
        summary: "Two events found.",
        questions: [],
        events: [
          { title: "Old meetup", date: "2020-01-10", startTime: "10:00", allDay: false, timeZone: "UTC" },
          { title: "Someday", date: "", allDay: true },
        ],
      })
  );
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.locator(".ai-event")).toHaveCount(1);
  await expect(page.locator(".ai-event")).toContainText("2020-01-10 · 10:00");
  await expect(page.locator(".ai-status")).toContainText("1 without a title or date was left out");
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Old meetup");
  await expect(page.getByText("This date has already passed.", { exact: true })).toHaveCount(1);
  await expect(page.getByLabel("End time", { exact: true })).not.toHaveValue("");
  await expect(
    page.getByText("End time not provided. Using a one-hour default; change it if needed.", { exact: true })
  ).toHaveCount(1);
});
test("a proposal with no usable event asks for more detail", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(
    () => (window.__aiPlan = { summary: "One event.", questions: [], events: [{ title: "Someday", date: "" }] })
  );
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.locator(".ai-error")).toContainText("need clarification");
  await expect(page.locator(".ai-results")).toBeHidden();
});

test("accounts outside AI preview see an explanation before any generation request", async ({ page }) => {
  await openAssistant(page);
  await page.evaluate(async () => {
    const api = window.SnapCal.googleAuth.api;
    window.SnapCal.googleAuth.api = async (path, init) =>
      path === "/v1/ai/status"
        ? {
            available: false,
            preview: true,
            message: "AI is in a limited preview for selected accounts. Local import is available to everyone.",
          }
        : api(path, init);
    const saved = await window.SnapCal.googleAuth.session();
    await window.chrome.storage.session.set({ googleDashboardSession: saved });
  });
  await expect(page.locator(".ai-status")).toContainText("limited preview");
  await page.getByLabel("What would you like to plan?").fill("Meeting tomorrow at 2pm");
  await expect(page.getByRole("button", { name: "Generate proposal" })).toBeDisabled();
  expect(await page.evaluate(() => window.__aiCalls.length)).toBe(0);
});

test("event review offers custom categories and website-style blue actions", async ({ page }, testInfo) => {
  await openAssistant(page);
  await compose(page);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Fitness", exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Before lunch", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: "Other", exact: true }).click();
  await page.getByRole("textbox", { name: "Custom category name" }).fill("Personal projects");
  await expect(page.getByRole("textbox", { name: "Custom category name" })).toHaveValue("Personal projects");
  await page.screenshot({ path: `/tmp/gcal-review-${testInfo.project.name}.png` });
  await noOverflow(page);
});

test("captured source enters the composer without starting generation", async ({ page }) => {
  await page.goto("/src/import/import.html?assistant=widget#ai");
  const id = "11111111-1111-4111-8111-111111111111";
  await page.evaluate(async (id) => {
    await window.chrome.storage.session.set({
      [`aiReview:${id}`]: { text: "Captured meeting on November 10", at: Date.now() },
    });
  }, id);
  await page.goto(`/src/import/import.html?assistant=widget&aiReview=${id}#ai`);
  await expect(page.getByLabel("What would you like to plan?")).toHaveValue("Captured meeting on November 10");
  await expect(page.locator("#ai-consent")).toHaveCount(0);
  expect(await page.evaluate(() => window.__mock.messages.some((m) => m.type === "ADD_EVENTS"))).toBe(false);
});

test("review keeps Notes visible and supports custom repeat intervals and weekdays", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByLabel("Notes", { exact: true })).toBeVisible();
  await page.getByLabel("Repeats", { exact: true }).selectOption("custom");
  await page.getByLabel("Repeat every", { exact: true }).fill("3");
  await page.getByLabel("Repeat unit", { exact: true }).selectOption("WEEKLY");
  await page.getByLabel("Monday", { exact: true }).check();
  await page.getByLabel("Friday", { exact: true }).check();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const messages = window.__mock.messages.filter((m) => m.type === "DRAFT_SAVE");
        return messages.at(-1)?.events[0]?.repeat;
      })
    )
    .toEqual({ freq: "WEEKLY", interval: 3, byDay: ["MO", "FR"], until: "" });
  await noOverflow(page);
});

test("connected Calendar keeps direct save and Calendar editing visible together", async ({ page }) => {
  await openAssistant(page);
  await page.evaluate(() => (window.__mock.connected = true));
  await compose(page);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add to Calendar", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit in Google Calendar", exact: true })).toBeVisible();
});

test("an AI event without an end time shows an editable one-hour default", async ({ page }) => {
  await openAssistant(page);
  await compose(page);
  await page.evaluate(() => {
    window.__aiPlan.events[0].endTime = "";
  });
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByLabel("End time", { exact: true })).not.toHaveValue("");
  await expect(
    page.getByText("End time not provided. Using a one-hour default; change it if needed.", { exact: true })
  ).toBeVisible();
  await page.getByLabel("End time", { exact: true }).fill("15:30");
  await page.getByRole("button", { name: "Add to Calendar", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__mock.messages.some((message) => message.type === "OPEN_CALENDAR")))
    .toBe(true);
});

test("long extraction shows partial previews and section progress before enabling review", async ({ page }) => {
  await openAssistant(page);
  await page.evaluate(() => {
    window.SnapCal.googleAuth.api = async (_path, init) => {
      init.onProgress({ completed: 1, total: 3, events: window.__aiPlan.events });
      return new Promise((resolve) => {
        window.__finishAi = () => resolve(window.__aiPlan);
      });
    };
  });
  await compose(page);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByText("Extracting details… 1 of 3 sections")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Events found so far" })).toBeVisible();
  await expect(page.locator(".ai-event")).toContainText("Design review");
  await expect(page.getByRole("button", { name: "Review 1 event", exact: true })).toHaveCount(0);
  await page.evaluate(() => window.__finishAi());
  await expect(page.getByRole("button", { name: "Review 1 event", exact: true })).toBeEnabled();
});

test("confirmed conference remains reviewable while performance details need clarification", async ({ page }) => {
  await openAssistant(page);
  await page.evaluate(() => {
    window.__aiPlan = {
      summary: "Conference confirmed.",
      questions: ["What time is the Gwen Stefani performance?"],
      events: [
        {
          title: "Microsoft Ignite",
          date: "2026-11-17",
          endDate: "2026-11-20",
          allDay: true,
          startTime: "",
          endTime: "",
          location: "Moscone Center",
          timeZone: "America/Los_Angeles",
          details: "",
        },
      ],
    };
  });
  await compose(page);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByText("Other activities need details", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review 1 event", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Review 1 event", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Microsoft Ignite");
});
