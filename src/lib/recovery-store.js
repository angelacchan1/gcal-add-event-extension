/** Device-only drafts and save journals. All writes go through the service worker. */
(function (global) {
  "use strict";
  const KEY = "eventRecovery";
  const DAY = 86400000;
  const DRAFT_DAYS = 7;
  const RECEIPT_DAYS = 30;
  const UNDO_MS = 30 * 60 * 1000;
  function cleanEvent(raw) {
    if (!raw || typeof raw !== "object") throw new Error("Invalid draft.");
    const event = {};
    for (const key of [
      "title",
      "date",
      "startTime",
      "endDate",
      "endTime",
      "timeZone",
      "location",
      "details",
      "category",
      "suggestedCategory",
      "url",
    ]) {
      if (typeof raw[key] === "string")
        event[key] = raw[key].slice(0, key === "details" ? 8000 : key === "url" ? 2000 : 500);
    }
    event.allDay = raw.allDay === true;
    if (typeof raw.openedCalendarUrl === "string" && raw.openedCalendarUrl.length <= 50000)
      event.openedCalendarUrl = raw.openedCalendarUrl;
    if (raw.aiExtracted === true) event.aiExtracted = true;
    event.repeat = raw.repeat && typeof raw.repeat === "object" ? JSON.parse(JSON.stringify(raw.repeat)) : null;
    if (Array.isArray(raw.recurrenceRules))
      event.recurrenceRules = raw.recurrenceRules
        .filter((r) => typeof r === "string" && /^(RRULE:|EXDATE[;:]|RDATE[;:])/.test(r) && !/[\r\n]/.test(r))
        .slice(0, 50)
        .map((r) => r.slice(0, 2000));
    if (Array.isArray(raw.checks))
      event.checks = raw.checks
        .slice(0, 20)
        .map((c) => ({ field: String(c.field).slice(0, 30), message: String(c.message).slice(0, 300) }));
    if (Number.isFinite(raw.travelMinutes)) event.travelMinutes = Math.max(0, Math.min(raw.travelMinutes, 240));
    return event;
  }
  function createStore(storage, { now = () => Date.now(), uuid = () => crypto.randomUUID() } = {}) {
    let queue = Promise.resolve();
    function transact(update) {
      const run = queue.then(async () => {
        const stored = (await storage.get(KEY))[KEY];
        const value = stored && typeof stored === "object" ? stored : {};
        const state = {
          drafts: (Array.isArray(value.drafts) ? value.drafts : [])
            .filter((d) => d.at > now() - DRAFT_DAYS * DAY)
            .slice(-20),
          receipts: (Array.isArray(value.receipts) ? value.receipts : [])
            .filter((r) => r.at > now() - RECEIPT_DAYS * DAY)
            .slice(-200),
          jobs: (Array.isArray(value.jobs) ? value.jobs : []).filter((j) => j.at > now() - DRAFT_DAYS * DAY).slice(-5),
        };
        const result = await update(state);
        if (new TextEncoder().encode(JSON.stringify(state)).byteLength > 4000000)
          throw new Error("Local recovery storage is full. Delete old drafts or batches in Drafts & History.");
        await storage.set({ [KEY]: state });
        return result;
      });
      queue = run.catch(() => {});
      return run;
    }
    return {
      list: () => transact((state) => structuredClone(state)),
      saveDraft: (id, events, source) =>
        transact((state) => {
          const drafts = events.slice(0, 150).map(cleanEvent);
          const entry = { id: id || uuid(), at: now(), events: drafts, source: String(source || "text").slice(0, 20) };
          state.drafts = [...state.drafts.filter((d) => d.id !== entry.id), entry].slice(-20);
          return entry;
        }),
      deleteDraft: (id) =>
        transact((state) => {
          state.drafts = state.drafts.filter((d) => d.id !== id);
        }),
      putJob: (job) =>
        transact((state) => {
          const kept = state.jobs.filter((j) => j.id !== job.id);
          if (kept.length >= 5) {
            const disposable = kept.findIndex((j) => ["saved", "failed"].includes(j.state));
            if (disposable === -1)
              throw new Error(
                "Five unfinished batches are stored. Resume or discard one in Drafts & History before saving another."
              );
            kept.splice(disposable, 1);
          }
          state.jobs = [...kept, structuredClone(job)];
          return job;
        }),
      deleteJob: (id) =>
        transact((state) => {
          state.jobs = state.jobs.filter((job) => job.id !== id);
        }),
      receipt: (receipt) =>
        transact((state) => {
          const entry = { ...structuredClone(receipt), id: receipt.id || uuid(), at: now() };
          state.receipts = [...state.receipts.filter((r) => r.id !== entry.id), entry].slice(-200);
          return entry;
        }),
      undo: (created) =>
        transact((state) => {
          for (const receipt of state.receipts) {
            if (
              receipt.created?.every((entry) =>
                created.some((item) => item.id === entry.id && item.calendarId === entry.calendarId)
              )
            )
              receipt.undone = true;
          }
        }),
      clear: () =>
        transact((state) => {
          state.drafts = [];
          state.receipts = [];
          state.jobs = [];
        }),
    };
  }
  const api = { KEY, DRAFT_DAYS, RECEIPT_DAYS, UNDO_MS, cleanEvent, createStore };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).recoveryStore = api;
})(globalThis);
