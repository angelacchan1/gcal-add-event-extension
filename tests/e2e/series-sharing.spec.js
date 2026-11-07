const { test, expect } = require("./fixtures");
const fs = require("node:fs/promises");

test("sharing an imported series preserves repeats and exclusions in a file without private notes", async ({
  page,
}) => {
  await page.goto("/src/import/import.html");
  await page.locator("#ics-input").setInputFiles({
    name: "series.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20261110T140000Z\r\nDTEND:20261110T150000Z\r\nSUMMARY:Weekly review\r\nDESCRIPTION:Private phone 555-0100\r\nRRULE:FREQ=WEEKLY;BYDAY=TU\r\nEXDATE:20261117T140000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    ),
  });
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Weekly review");
  await page.getByText("More actions", { exact: true }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy link", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Save QR code", exact: true })).toBeHidden();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export series (.ics)", exact: true }).click();
  const download = await downloading;
  const text = await fs.readFile(await download.path(), "utf8");
  expect(text).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU");
  expect(text).toContain("EXDATE:20261117T140000Z");
  expect(text).not.toContain("555-0100");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Weekly review");
});
