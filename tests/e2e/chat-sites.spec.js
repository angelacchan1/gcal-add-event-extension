const { test, expect, CONTENT_SCRIPTS } = require("./fixtures");

// Chat apps (Discord) move focus to their message box when a key comes from outside their own fields. The card
// lives in a closed shadow root, so its fields look like "outside" to the page unless the card keeps keys in.
test("typing in the card on a chat site stays in the card", async ({ page }) => {
  await page.goto("/tests/e2e/pages/chat-app.html");
  for (const file of CONTENT_SCRIPTS) await page.addScriptTag({ url: `/${file}` });
  // The card's promise settles when it closes, so don't wait on it here.
  await page.evaluate(() => {
    window.SnapCal.eventPanel.openEventPanel(
      [{ title: "Club fair", date: "2026-11-13", startTime: "14:00", endTime: "16:00", location: "Ho Plaza" }],
      {
        source: "highlight",
        foundText: true,
        calendar: { connected: false, email: "", calendars: [], locale: { saveDrafts: false } },
        onSubmit: async () => {},
      }
    );
  });
  const title = page.getByLabel("Title", { exact: true });
  await title.click();
  await title.press("ControlOrMeta+A");
  await page.keyboard.type("Club fair setup");
  await expect(title).toHaveValue("Club fair setup");
  await expect(title).toBeFocused();
  const place = page.getByPlaceholder("Add location");
  await place.click();
  await page.keyboard.type(" B");
  await expect(place).toHaveValue("Ho Plaza B");
  await expect(page.locator("#composer")).toHaveValue("");
  // The card's own shortcuts still work: Esc closes it.
  await page.keyboard.press("Escape");
  await expect(title).toBeHidden();
});
