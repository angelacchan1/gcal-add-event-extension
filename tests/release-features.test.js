const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, randomBytes } = require("node:crypto");
const { createStore, cleanEvent } = require("../src/lib/recovery-store.js");
const locale = require("../src/lib/locale-preferences.js");
const parser = require("../src/lib/event-parser.js");
const dates = require("../src/lib/date-parser.js");
const importer = require("../src/lib/calendar-import.js");
const exporter = require("../src/lib/calendar-export.js");
const google = require("../src/lib/google-calendar.js");
const scheduling = require("../src/lib/scheduling.js");
const links = require("../src/lib/event-links.js");
const models = require("../src/lib/ocr-languages.js");
const backup = require("../scripts/backup-db.js");
function memory() {
  let data = {};
  return {
    get: async () => structuredClone(data),
    set: async (value) => {
      data = structuredClone(value);
    },
  };
}
const draft = {
  title: "Review",
  date: "2026-10-22",
  endDate: "2026-10-22",
  startTime: "14:00",
  endTime: "15:00",
  allDay: false,
  timeZone: "UTC",
  location: "Studio 4",
  details: "",
  repeat: null,
};
test("drafts survive store recreation; concurrent edits do not lose other drafts", async () => {
  const storage = memory();
  const store = createStore(storage);
  const [a, b] = await Promise.all([store.saveDraft("a", [draft], "text"), store.saveDraft("b", [draft], "image")]);
  assert.equal(a.id, "a");
  assert.equal(b.id, "b");
  assert.equal((await createStore(storage).list()).drafts.length, 2);
  await store.deleteDraft("a");
  assert.equal((await store.list()).drafts[0].id, "b");
});
test("drafts expire after 7 days and receipts after 30; Undo remains discoverable", async () => {
  let now = 1000000000000;
  const store = createStore(memory(), { now: () => now });
  await store.saveDraft("a", [draft], "text");
  await store.receipt({ id: "r", mode: "saved", created: [{ id: "e", calendarId: "primary" }], events: [draft] });
  now += 8 * 86400000;
  assert.equal((await store.list()).drafts.length, 0);
  await store.undo([{ id: "e", calendarId: "primary" }]);
  assert.equal((await store.list()).receipts[0].undone, true);
  now += 30 * 86400000;
  assert.equal((await store.list()).receipts.length, 0);
});
test("local persistence drops screenshots and OAuth tokens", () => {
  const event = cleanEvent({
    ...draft,
    token: "private-token",
    imageDataUrl: "data:image/png;base64,private",
    details: "a".repeat(9000),
  });
  assert.equal(event.details.length, 8000);
  assert.equal(event.token, undefined);
  assert.equal(event.imageDataUrl, undefined);
});
test("explicit date order works for yearless dates and restores automatic parsing", () => {
  const now = new Date(2026, 0, 1);
  dates.setDayFirst(false);
  assert.equal(
    dates.withDateOrder("day-first", () => parser.parseEvent("Review 03/04 at 2pm", now)).date,
    "2026-04-03"
  );
  assert.equal(parser.parseEvent("Review 03/04 at 2pm", now).date, "2026-03-04");
  assert.equal(locale.normalizeDates("03.04.2026", "month-first"), "2026-03-04");
});
test("default duration changes assumed times, preserves explicit ranges and rolls midnight", () => {
  const single = parser.parseEvent("Review October 22, 2026 at 11:45pm");
  const [adjusted] = locale.apply([single], { duration: 30, timeZone: "Europe/Paris" });
  assert.equal(adjusted.endTime, "00:15");
  assert.equal(adjusted.endDate, "2026-10-23");
  assert.equal(adjusted.timeZone, "Europe/Paris");
  const range = parser.parseEvent("Review October 22, 2026 2pm to 5pm");
  assert.equal(locale.apply([range], { duration: 30 })[0].endTime, "17:00");
});
test("ICS round trip preserves event date/time and multiline notes", () => {
  const event = { ...draft, details: "First line\nSecond line, with comma" };
  const [result] = importer.parse(exporter.serialize(event)).events;
  for (const field of ["title", "date", "endDate", "startTime", "endTime", "details"])
    assert.equal(result[field], event[field]);
});

test("ICS imports normalize differing IANA/UTC end zones without changing the instant", () => {
  const [event] = importer.parse(
    "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART;TZID=America/New_York:20261022T140000\r\nDTEND:20261022T190000Z\r\nSUMMARY:Review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
  ).events;
  assert.equal(event.startTime, "14:00");
  assert.equal(event.endTime, "15:00");
  assert.equal(event.timeZone, "America/New_York");
});

test("ICS export keeps full notes instead of applying the Calendar URL length limit", () => {
  const notes = "Long notes. ".repeat(400);
  assert.equal(importer.parse(exporter.serialize({ ...draft, details: notes })).events[0].details, notes.trim());
});
test("ICS all-day exclusive end converts correctly and recurrence exclusions round trip", () => {
  const event = {
    ...draft,
    allDay: true,
    startTime: "",
    endTime: "",
    endDate: "2026-10-24",
    recurrenceRules: ["RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE;VALUE=DATE:20261029"],
  };
  const [result] = importer.parse(exporter.serialize(event)).events;
  assert.equal(result.endDate, "2026-10-24");
  assert.equal(result.recurrenceRules.length, 2);
  const resource = google.eventResource(result, { timeZone: "UTC" });
  assert.equal(resource.recurrence.length, 2);
});
test("ICS malformed files, oversized imports and detached recurrence exceptions are rejected", () => {
  assert.throws(() => importer.parse("Not a calendar"));
  assert.throws(() => importer.parse("a".repeat(2000001)), /2 MB/);
  assert.throws(
    () =>
      importer.parse(
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20261022T140000Z\r\nRECURRENCE-ID:20261022T140000Z\r\nEND:VEVENT\r\nEND:VCALENDAR"
      ),
    /recurrence instance/
  );
});
test("conference links preserve real URLs, reject lookalike hosts and credential URLs", () => {
  assert.deepEqual(
    links.meetingLinks({
      details:
        "Join https://meet.google.com/abc-defg-hij. https://zoom.us.evil.example/meeting https://user:pass@zoom.us/meeting",
    }),
    ["https://meet.google.com/abc-defg-hij"]
  );
  assert.match(
    links.withMeetingLinks({ location: "https://zoom.us/j/123" }).details,
    /Meeting: https:\/\/zoom.us\/j\/123/
  );
});
test("suggested free times avoid all overlaps and do not move recurring events", () => {
  const window = { start: new Date("2026-10-22T14:00Z"), end: new Date("2026-10-22T15:00Z") };
  const busy = [{ start: Date.parse("2026-10-22T14:00Z"), end: Date.parse("2026-10-22T16:00Z") }];
  const offered = scheduling.alternatives(draft, busy, window, "UTC");
  assert.equal(offered[0].startTime, "16:00");
  assert.equal(offered.length, 3);
  assert.equal(scheduling.alternatives({ ...draft, repeat: {} }, busy, window, "UTC").length, 0);
});
test("Calendar retries reuse an owned ID after an uncertain insert; foreign IDs are rejected", async () => {
  const resource = { id: "abc123", summary: "Review", extendedProperties: { private: { gcalAddEvent: "abc123" } } };
  const requests = [];
  const client = google.createClient({
    fetchImpl: async (url, init) => {
      requests.push(init.method);
      return init.method === "POST"
        ? Response.json({}, { status: 409 })
        : Response.json({ id: resource.id, extendedProperties: resource.extendedProperties, status: "confirmed" });
    },
  });
  assert.equal((await client.insertEvent("token", "primary", resource)).id, "abc123");
  assert.deepEqual(requests, ["POST", "GET"]);
  const foreign = google.createClient({
    fetchImpl: async (_url, init) =>
      init.method === "POST" ? Response.json({}, { status: 409 }) : Response.json({ id: "abc123" }),
  });
  await assert.rejects(foreign.insertEvent("token", "primary", resource), { code: "exists" });
});
test("Calendar updates use If-Match and report concurrent changes without overwriting", async () => {
  const client = google.createClient({
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, "PATCH");
      assert.equal(init.headers["If-Match"], '"version-1"');
      return Response.json({}, { status: 412 });
    },
  });
  await assert.rejects(client.updateEvent("token", "primary", "event", { summary: "Changed" }, '"version-1"'), {
    code: "changed",
  });
});
test("OCR packs reject unknown languages and corrupted downloads", async () => {
  global.crypto ||= webcrypto;
  await assert.rejects(models.verified(new Response("bad"), "spa"), /incomplete/);
  await assert.rejects(models.download("unsupported"), /Unknown/);
  assert.deepEqual(Object.keys(models.PACKS), ["spa", "fra", "deu"]);
});
test("encrypted backups restore schema and rows; tampering and wrong keys fail", () => {
  const sql =
    "CREATE TABLE installs (id TEXT); CREATE TABLE daily (day TEXT); CREATE TABLE account_events (id TEXT); INSERT INTO installs VALUES ('sample');";
  const key = randomBytes(32);
  const bytes = backup.encrypt(sql, key);
  assert.equal(backup.verifyBackup(sql, bytes, key).counts.installs, 1);
  assert.throws(() => backup.decrypt(bytes, randomBytes(32)));
  const corrupt = Buffer.from(bytes);
  corrupt[40] ^= 1;
  assert.throws(() => backup.decrypt(corrupt, key));
  assert.ok(!bytes.includes(Buffer.from("sample")));
});
test("operations alerts contain only fixed messages and aggregate codes", async () => {
  const ops = await import("../server/src/operations.js");
  const today = new Date().toISOString().slice(0, 10);
  const messages = ops.alerts([
    { day: today, service: "login", status: 503, count: 20 },
    { day: today, service: "worker", status: 429, count: 200 },
  ]);
  assert.ok(messages.length >= 2);
  assert.match(messages.join(" "), /rate limits/i);
});

test("duration preferences never move syllabus deadlines or overwrite imported end times", () => {
  const syllabus = require("../src/lib/syllabus.js");
  const [item] = syllabus.findItems("October 22, 2026 Assignment due 11:59pm", new Date(2026, 9, 20));
  const deadline = syllabus.toDraft(item);
  const [adjusted] = locale.apply([deadline], { duration: 120 });
  assert.equal(adjusted.endTime, "23:59");
  assert.equal(adjusted.endDate, "2026-10-22");
  const imported = { ...draft, endTime: "16:00", details: "Review at 2pm" };
  assert.equal(locale.apply([imported], { duration: 30 })[0].endTime, "16:00");
  const [parsed] = locale.apply([parser.parseEvent("Review October 22, 2026 at 2pm")], { duration: 30 });
  assert.equal(parsed.endTime, "14:30");
  assert.equal(
    locale.apply([parsed], { duration: 120 })[0].endTime,
    "14:30",
    "defaults apply once, not to reviewed drafts"
  );
});
