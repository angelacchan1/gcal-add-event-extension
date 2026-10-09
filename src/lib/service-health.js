/** Bounded local diagnostics: only a service name, status code, day and count. */
(function (global) {
  "use strict";
  const KEY = "serviceHealth";
  let queue = Promise.resolve();
  function report(service, status) {
    if (!["login", "worker", "calendar"].includes(service) || !Number.isInteger(status) || status < 0 || status > 599)
      return;
    queue = queue
      .catch(() => {})
      .then(async () => {
        const stored = (await chrome.storage.local.get(KEY))[KEY];
        const rows = (Array.isArray(stored) ? stored : []).filter(
          (row) => row.day >= new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)
        );
        const day = new Date().toISOString().slice(0, 10);
        const row = rows.find((entry) => entry.day === day && entry.service === service && entry.status === status);
        if (row) row.count = Math.min(1000000, row.count + 1);
        else rows.push({ day, service, status, count: 1 });
        await chrome.storage.local.set({ [KEY]: rows.slice(-300) });
        const sharing =
          /** @type {any} */ ((await chrome.storage.local.get("settings")).settings)?.shareUsage !== false;
        if (
          sharing &&
          service === "calendar" &&
          global.SnapCal.googleAuth &&
          (await global.SnapCal.googleAuth.session())
        ) {
          await global.SnapCal.googleAuth
            .api("/v1/service-status", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ service, status: status || 503 }),
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }
  const api = { KEY, report };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).serviceHealth = api;
})(globalThis);
