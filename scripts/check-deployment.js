/** Public smoke checks only: no tokens, user data, or Calendar/model calls. */
const assert = require("node:assert/strict");
const API = process.env.GCAL_API_URL || "https://gcal-add-event-usage.gcal-add-event-extension.workers.dev";
const SITE = process.env.GCAL_SITE_URL || "https://gcal-add-event-site.gcal-add-event-extension.workers.dev";
async function request(url, method = "GET") {
  const response = await fetch(url, {
    method,
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
    cache: "no-store",
  });
  assert.equal(response.status, 200, `${method} ${url} answered ${response.status}`);
  return response;
}
async function main() {
  assert.equal((await (await request(`${API}/v1/health`)).json()).ok, true, "Database health probe failed");
  assert.ok((await (await request(`${API}/v1/auth/config`)).json()).clientId, "OAuth configuration missing");
  const html = await (await request(`${SITE}/`)).text();
  assert.match(html, /Download now/, "Homepage download action missing");
  const privacy = await (await request(`${SITE}/privacy.html`)).text();
  assert.match(privacy, /Delete my account/, "Published account-deletion privacy text missing");
  const zip = await request(`${SITE}/downloads/gcal-add-event-extension.zip`, "HEAD");
  assert.match(zip.headers.get("content-type") || "", /zip|octet-stream/, "Download does not serve a ZIP");
  console.log("Public homepage, privacy, ZIP download, OAuth configuration and database health checks passed.");
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
