const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");
const recoveryStore = require("../src/lib/recovery-store.js");

const source = fs.readFileSync(require.resolve("../src/background.js"), "utf8");
const handler = source.slice(
  source.indexOf("async function handleAddEvents("),
  source.indexOf("async function handleUndoAdd(")
);

async function failedBatch(cleanupFails) {
  const attempted = [];
  const deleted = [];
  const context = {
    crypto: { randomUUID },
    MAX_EVENTS_PER_ADD: 150,
    TRAVEL_COLOR_ID: "8",
    runningJobs: new Set(),
    recovery: recoveryStore.createStore({ get: async () => ({}), set: async () => {} }),
    isCalendarConnected: async () => true,
    SnapCal: { recoveryStore, googleAuth: { session: async () => null } },
    calendarUrl: { canOpenDirectly: () => true },
    calendarPrefs: { get: async () => ({ calendarId: "primary", colorId: "", reminders: {} }) },
    timeZones: { browserTimeZone: () => "UTC" },
    calendarPreferences: { COLOR_IDS: [""] },
    reminders: { remindersFor: () => null },
    googleCalendar: { eventResource: (event) => ({ summary: event.title }) },
    calendarAccess: { withToken: (run) => run("token") },
    calendarClient: {
      connectedEmail: async () => "tester@example.com",
      insertEvent: async (_token, calendarId, resource) => {
        attempted.push(resource.id);
        if (attempted.length === 2) throw new Error("Response timed out");
        return { id: resource.id, calendarId };
      },
      deleteEvent: async (_token, _calendarId, id) => {
        deleted.push(id);
        if (cleanupFails) throw new Error("Offline");
      },
    },
    rememberUndoable: async () => {},
    logAdded: async () => assert.fail("Failed batches must not log success"),
  };
  vm.createContext(context);
  vm.runInContext(handler, context);
  await assert.rejects(context.handleAddEvents({ events: [{ title: "First" }, { title: "Second" }] }), {
    code: cleanupFails ? "partial" : "batch",
  });
  assert.deepEqual(deleted, attempted);
  assert.equal(new Set(attempted).size, 2);
  assert.ok(attempted.every((id) => /^[0-9a-f]{32}$/.test(id)));
}

test("failed batches clean up successful and uncertain inserts", () => failedBatch(false));
test("unconfirmed cleanup warns about partial saves instead of falling back", () => failedBatch(true));

function resumableContext() {
  const data = {};
  const remote = new Map();
  const inserts = [];
  const context = {
    crypto: { randomUUID },
    MAX_EVENTS_PER_ADD: 150,
    TRAVEL_COLOR_ID: "8",
    runningJobs: new Set(),
    recovery: recoveryStore.createStore({
      get: async () => structuredClone(data),
      set: async (value) => Object.assign(data, structuredClone(value)),
    }),
    isCalendarConnected: async () => true,
    SnapCal: { recoveryStore, googleAuth: { session: async () => null } },
    calendarUrl: { canOpenDirectly: () => true },
    calendarPrefs: { get: async () => ({ calendarId: "primary", colorId: "", reminders: {} }) },
    timeZones: { browserTimeZone: () => "UTC" },
    calendarPreferences: { COLOR_IDS: [""] },
    reminders: { remindersFor: () => null },
    googleCalendar: { eventResource: (event) => ({ summary: event.title }) },
    calendarAccess: { withToken: (run) => run("token") },
    calendarClient: {
      connectedEmail: async () => "tester@example.com",
      getEvent: async (_token, _calendar, id) => {
        if (!remote.has(id)) throw Object.assign(new Error("Missing"), { code: "not-found" });
        return remote.get(id);
      },
      insertEvent: async (_token, calendarId, resource) => {
        inserts.push(resource.id);
        assert.ok(!remote.has(resource.id), "Recovery must not reinsert an existing event");
        remote.set(resource.id, structuredClone(resource));
        return { id: resource.id, calendarId, htmlLink: "https://calendar.google.com/" };
      },
      deleteEvent: async (_token, _calendar, id) => remote.delete(id),
    },
    rememberUndoable: async () => {},
    logAdded: async (_event, _source, _category, _link, options) => ({ id: options.recordId }),
  };
  vm.createContext(context);
  vm.runInContext(handler, context);
  return { context, remote, inserts };
}

test("interrupted batches reuse the original IDs and skip events saved before suspension", async () => {
  const { context, remote, inserts } = resumableContext();
  const plans = ["First", "Second"].map((title) => {
    const id = randomUUID().replaceAll("-", "");
    return {
      event: { title, date: "2026-10-22" },
      resource: { id, summary: title, extendedProperties: { private: { gcalAddEvent: id } } },
      created: null,
      travel: null,
    };
  });
  remote.set(plans[0].resource.id, { ...plans[0].resource, htmlLink: "https://calendar.google.com/" });
  await context.recovery.putJob({
    id: "interrupted",
    at: Date.now(),
    email: "tester@example.com",
    calendarId: "primary",
    plans,
    state: "saving",
    total: 2,
    completed: 0,
  });
  const result = await context.handleAddEvents({ jobId: "interrupted", events: plans.map((plan) => plan.event) });
  assert.deepEqual(inserts, [plans[1].resource.id]);
  assert.equal(result.created.length, 2);
  const state = await context.recovery.list();
  assert.equal(state.jobs[0].state, "saved");
  assert.equal(state.jobs[0].completed, 2);
  assert.equal(state.receipts[0].email, "tester@example.com");
  await context.handleAddEvents({ jobId: "interrupted", events: plans.map((plan) => plan.event) });
  assert.equal(inserts.length, 1, "Retrying a completed job cannot create copies");
});

test("destination account changes are rejected before any insert", async () => {
  const { context, inserts } = resumableContext();
  await assert.rejects(
    context.handleAddEvents({ events: [{ title: "Private event" }], expectedEmail: "other@example.com" }),
    { code: "auth" }
  );
  assert.equal(inserts.length, 0);
});

test("recovery refuses another account's batch", async () => {
  const { context, inserts } = resumableContext();
  await context.recovery.putJob({
    id: "other",
    at: Date.now(),
    email: "other@example.com",
    plans: [],
    state: "saving",
  });
  await assert.rejects(
    context.handleAddEvents({ jobId: "other", events: [{ title: "Private event" }] }),
    /account that started/
  );
  assert.equal(inserts.length, 0);
});

test("a full journal never evicts unfinished batches", async () => {
  const { context } = resumableContext();
  for (let i = 0; i < 5; i++) await context.recovery.putJob({ id: String(i), at: Date.now(), state: "needs-check" });
  await assert.rejects(context.recovery.putJob({ id: "new", at: Date.now(), state: "saving" }), /Five unfinished/);
  assert.equal((await context.recovery.list()).jobs.length, 5);
  await context.recovery.deleteJob("0");
  await context.recovery.putJob({ id: "new", at: Date.now(), state: "saving" });
  assert.equal((await context.recovery.list()).jobs.at(-1).id, "new");
});

test("direct saves reject a Calendar identity different from the app sign-in", async () => {
  const { context, inserts } = resumableContext();
  context.SnapCal.googleAuth.session = async () => ({ user: { email: "another@example.com" } });
  await assert.rejects(context.handleAddEvents({ events: [{ title: "Private meeting" }] }), {
    code: "account_mismatch",
  });
  assert.equal(inserts.length, 0);
});
