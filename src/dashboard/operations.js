(function () {
  "use strict";
  const { googleAuth, dom, requireLogin } = globalThis.SnapCal;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  let timer = 0;
  let revision = 0;
  let loading = false;
  async function refresh() {
    if (loading || $("operations").hidden) return;
    loading = true;
    $("refresh").disabled = true;
    const current = revision;
    $("ops-status").textContent = "Checking service status...";
    try {
      const user = await googleAuth.verify();
      if (user?.role !== "admin") throw new Error("Admin sign-in is required.");
      const data = await googleAuth.api("/v1/ops");
      if (current !== revision) return;
      $("ops-error").hidden = true;
      $("alerts").replaceChildren(
        ...(data.alerts.length ? data.alerts : ["No threshold alerts in the observed counters."]).map((alert) =>
          dom.el("li", {}, [alert])
        )
      );
      $("coverage").textContent = data.coverage;
      $("service-rows").replaceChildren(
        ...data.rows.map((row) =>
          dom.el("p", {}, [
            `${row.day} · ${row.service} · HTTP ${row.status} · ${row.count.toLocaleString()} request(s)`,
          ])
        )
      );
      if (!data.rows.length) $("service-rows").textContent = "No service counters received yet.";
      const local = /** @type {any[]} */ ((await chrome.storage.local.get("serviceHealth")).serviceHealth || []);
      if (current !== revision) return;
      $("local-health").replaceChildren(
        ...local.map((row) =>
          dom.el("p", {}, [
            `${row.day} · ${row.service} · ${row.status || "Network unavailable"} · ${row.count} failure(s)`,
          ])
        )
      );
      if (!local.length) $("local-health").textContent = "No recorded local failures.";
      $("ops-status").textContent =
        `Last checked ${new Date().toLocaleTimeString()}. Refreshes every minute while this page is visible.`;
    } catch (error) {
      if (current === revision) {
        $("ops-error").hidden = false;
        $("ops-error").textContent = error.message;
        $("ops-status").textContent = "Status unavailable. Retry or check the provider dashboards.";
      }
    } finally {
      loading = false;
      $("refresh").disabled = false;
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[googleAuth.SESSION_KEY]) {
      revision++;
      clearInterval(timer);
      $("operations").hidden = true;
      $("service-rows").replaceChildren();
      $("alerts").replaceChildren();
      $("local-health").replaceChildren();
      location.reload();
    }
  });
  $("refresh").addEventListener("click", refresh);
  requireLogin("admin").then(async () => {
    $("operations").hidden = false;
    await refresh();
    timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 60000);
  });
})();
