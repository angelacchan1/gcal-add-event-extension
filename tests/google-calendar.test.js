const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const googleCalendar = require("../src/lib/google-calendar.js");
const { createCalendarAuth, REQUIRED_SCOPES } = require("../src/lib/calendar-auth.js");

const { eventResource, eventWindow, createClient, conflictMessage, CalendarError } = googleCalendar;

const timed = {
  title: "Fall Mixer",
  date: "2026-10-16",
  startTime: "19:00",
  endDate: "2026-10-16",
  endTime: "21:00",
  allDay: false,
  timeZone: "",
  location: "Willard Straight Hall",
  details: "Free food",
  repeat: null,
};

/** A fetch that records requests and answers from a list. */
function fakeFetch(...answers) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url: String(url), init });
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => answer.body,
    };
  };
  return { fetchImpl, requests };
}

describe("eventResource", () => {
  test("turns a timed event into the API's shape, in the user's zone", () => {
    const resource = eventResource(timed, { timeZone: "America/New_York", colorId: "5", reminders: [1440, 60] });
    assert.deepEqual(resource.start, { dateTime: "2026-10-16T19:00:00", timeZone: "America/New_York" });
    assert.deepEqual(resource.end, { dateTime: "2026-10-16T21:00:00", timeZone: "America/New_York" });
    assert.equal(resource.summary, "Fall Mixer");
    assert.equal(resource.location, "Willard Straight Hall");
    assert.equal(resource.description, "Free food");
    assert.equal(resource.colorId, "5");
    assert.deepEqual(resource.reminders.overrides, [
      { method: "popup", minutes: 1440 },
      { method: "popup", minutes: 60 },
    ]);
  });

  test("uses exclusive end dates for all-day events and adds the repeat rule", () => {
    const resource = eventResource(
      {
        ...timed,
        allDay: true,
        startTime: "",
        endTime: "",
        endDate: "2026-10-17",
        repeat: { freq: "WEEKLY", interval: 1, byDay: ["FR"], until: "2026-12-04" },
      },
      { timeZone: "America/New_York" }
    );
    assert.deepEqual(resource.start, { date: "2026-10-16" });
    assert.deepEqual(resource.end, { date: "2026-10-18" });
    assert.deepEqual(resource.recurrence, ["RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20261204"]);
    assert.deepEqual(resource.reminders, { useDefault: true });
    assert.equal("colorId" in resource, false);
  });

  test("keeps the event's own zone and needs a date", () => {
    const resource = eventResource({ ...timed, timeZone: "Europe/London" }, { timeZone: "America/New_York" });
    assert.equal(resource.start.timeZone, "Europe/London");
    assert.throws(() => eventResource({ ...timed, date: "" }, { timeZone: "UTC" }), /Pick a date/);
  });

  test("gives the conflict window as instants, and none for all-day events", () => {
    const window = eventWindow(timed, "America/New_York");
    assert.equal(window.start.toISOString(), "2026-10-16T23:00:00.000Z");
    assert.equal(window.end.toISOString(), "2026-10-17T01:00:00.000Z");
    assert.equal(eventWindow({ ...timed, allDay: true }, "UTC"), null);
  });
});

describe("Calendar API client", () => {
  test("inserts into the chosen calendar with the user's token", async () => {
    const { fetchImpl, requests } = fakeFetch({
      status: 200,
      body: { id: "abc", htmlLink: "https://www.google.com/calendar/event?eid=x" },
    });
    const created = await createClient({ fetchImpl }).insertEvent("token-1", "team@group.calendar.google.com", {
      summary: "x",
    });
    assert.deepEqual(created, {
      id: "abc",
      htmlLink: "https://www.google.com/calendar/event?eid=x",
      calendarId: "team@group.calendar.google.com",
    });
    assert.equal(
      requests[0].url,
      "https://www.googleapis.com/calendar/v3/calendars/team%40group.calendar.google.com/events"
    );
    assert.equal(requests[0].init.method, "POST");
    assert.equal(requests[0].init.headers.Authorization, "Bearer token-1");
    assert.equal(requests[0].init.credentials, "omit");
  });

  test("explains each kind of failure", async () => {
    const failing = (status, body = {}) => createClient(fakeFetch({ status, body }));
    await assert.rejects(failing(401).insertEvent("t", "primary", {}), { code: "auth" });
    await assert.rejects(
      failing(403, { error: { errors: [{ reason: "accessNotConfigured" }] } }).insertEvent("t", "primary", {}),
      { code: "setup", message: /Google Calendar API is off/ }
    );
    await assert.rejects(
      failing(403, { error: { errors: [{ reason: "insufficientPermissions" }] } }).insertEvent("t", "primary", {}),
      { code: "scope" }
    );
    await assert.rejects(failing(404).insertEvent("t", "gone", {}), { code: "not-found" });
    await assert.rejects(failing(503).insertEvent("t", "primary", {}), { code: "busy" });
    await assert.rejects(failing(400).insertEvent("t", "primary", {}), { code: "invalid" });
    await assert.rejects(createClient(fakeFetch(new TypeError("offline"))).insertEvent("t", "primary", {}), {
      code: "network",
    });
  });

  test("treats deleting an event that's already gone as done", async () => {
    await createClient(fakeFetch({ status: 404, body: {} })).deleteEvent("t", "primary", "abc");
    await createClient(fakeFetch({ status: 410, body: {} })).deleteEvent("t", "primary", "abc");
    await assert.rejects(createClient(fakeFetch({ status: 500, body: {} })).deleteEvent("t", "primary", "abc"), {
      code: "busy",
    });
  });

  test("lists writable calendars, main one first", async () => {
    const { fetchImpl, requests } = fakeFetch({
      status: 200,
      body: {
        items: [
          { id: "b", summary: "Clubs", backgroundColor: "#9fe1e7" },
          { id: "me@gmail.com", summary: "Me", primary: true, backgroundColor: "nope" },
          { summary: "no id" },
        ],
      },
    });
    const calendars = await createClient({ fetchImpl }).listCalendars("t");
    assert.deepEqual(calendars, [
      { id: "me@gmail.com", name: "Me", color: "#039be5", primary: true },
      { id: "b", name: "Clubs", color: "#9fe1e7", primary: false },
    ]);
    assert.match(requests[0].url, /minAccessRole=writer/);
  });

  test("finds busy, accepted, timed events that overlap", async () => {
    const { fetchImpl, requests } = fakeFetch({
      status: 200,
      body: {
        items: [
          {
            summary: "Chem lab",
            start: { dateTime: "2026-10-16T19:30:00-04:00" },
            end: { dateTime: "2026-10-16T20:45:00-04:00" },
          },
          { summary: "Free time", transparency: "transparent", start: { dateTime: "2026-10-16T19:00:00-04:00" } },
          { summary: "Holiday", start: { date: "2026-10-16" } },
          { summary: "Cancelled", status: "cancelled", start: { dateTime: "2026-10-16T19:00:00-04:00" } },
          {
            summary: "Declined",
            attendees: [{ self: true, responseStatus: "declined" }],
            start: { dateTime: "2026-10-16T19:00:00-04:00" },
          },
        ],
      },
    });
    const window = { start: new Date("2026-10-16T23:00:00Z"), end: new Date("2026-10-17T01:00:00Z") };
    const conflicts = await createClient({ fetchImpl }).findConflicts("t", ["primary", "primary"], window);
    assert.deepEqual(
      conflicts.map((item) => item.title),
      ["Chem lab"]
    );
    assert.equal(requests.length, 1, "each calendar is asked once");
    assert.match(requests[0].url, /singleEvents=true/);
    assert.match(requests[0].url, /timeMin=2026-10-16T23%3A00%3A00.000Z/);
  });

  test("reads the connected account's email", async () => {
    const { fetchImpl, requests } = fakeFetch({ status: 200, body: { email: "me@gmail.com" } });
    assert.equal(
      await createClient({ fetchImpl, userInfoUrl: "https://local/userinfo" }).connectedEmail("t"),
      "me@gmail.com"
    );
    assert.equal(requests[0].url, "https://local/userinfo");
  });
});

describe("conflictMessage", () => {
  test("names the first overlapping event and counts the rest", () => {
    const conflicts = [
      { title: "Chem lab", start: "2026-10-16T19:30:00-04:00", end: "2026-10-16T20:45:00-04:00" },
      { title: "Study group", start: "2026-10-16T20:00:00-04:00", end: "2026-10-16T21:00:00-04:00" },
    ];
    assert.equal(
      conflictMessage(conflicts, { timeZone: "America/New_York" }),
      "You have “Chem lab” and 1 other event then (7:30 PM–8:45 PM)."
    );
    assert.equal(conflictMessage([]), "");
  });
});

describe("calendar access", () => {
  /** A fake chrome.identity. */
  function fakeIdentity(results) {
    const calls = { get: [], removed: [] };
    return {
      calls,
      identity: {
        async getAuthToken(details) {
          calls.get.push(details);
          const result = results.length > 1 ? results.shift() : results[0];
          if (result instanceof Error) throw result;
          return result;
        },
        async removeCachedAuthToken({ token }) {
          calls.removed.push(token);
        },
      },
    };
  }

  test("asks for the Calendar scopes, with granular permissions", async () => {
    const { identity, calls } = fakeIdentity([{ token: "t1", grantedScopes: [...googleCalendar.SCOPES] }]);
    assert.equal(await createCalendarAuth(identity).token(true), "t1");
    assert.deepEqual(calls.get[0].scopes, [...googleCalendar.SCOPES]);
    assert.equal(calls.get[0].enableGranularPermissions, true);
    assert.equal(calls.get[0].interactive, true);
  });

  test("refuses a token missing calendar permission", async () => {
    const { identity, calls } = fakeIdentity([{ token: "t1", grantedScopes: ["openid", "email"] }]);
    await assert.rejects(createCalendarAuth(identity).token(true), { code: "scope" });
    assert.deepEqual(calls.removed, ["t1"]);
    assert.equal(REQUIRED_SCOPES.length, 2);
  });

  test("retries once with a fresh token when Google refuses the first", async () => {
    const { identity, calls } = fakeIdentity(["old", "new"]);
    const seen = [];
    const result = await createCalendarAuth(identity).withToken(async (token) => {
      seen.push(token);
      if (token === "old") throw new CalendarError("expired", "auth");
      return "done";
    });
    assert.equal(result, "done");
    assert.deepEqual(seen, ["old", "new"]);
    assert.deepEqual(calls.removed, ["old"]);
  });

  test("says how to connect when nothing was granted", async () => {
    const { identity } = fakeIdentity([new Error("OAuth2 not granted or revoked.")]);
    const auth = createCalendarAuth(identity);
    await assert.rejects(auth.token(false), /Connect Google Calendar in Settings/);
    assert.equal(await auth.isConnected(), false);
    const cancelled = createCalendarAuth(fakeIdentity([new Error("The user did not approve access.")]).identity);
    await assert.rejects(cancelled.token(true), /wasn't allowed/);
  });

  test("in a browser without Chrome's sign-in (Edge, Brave), says events open in a tab instead", async () => {
    const edge = createCalendarAuth(fakeIdentity([new Error("This API is not supported on Microsoft Edge.")]).identity);
    await assert.rejects(edge.token(true), /needs Google Chrome/);
  });
});
