/** Aggregate status codes only. Never receives bodies, tokens, URLs, or account identities. */
const buckets = new Map();
const services = new Set(["login", "worker", "calendar"]);
export function recordStatus(service, status, count = 1) {
  if (!services.has(service) || !Number.isInteger(status) || status < 100 || status > 599) return;
  const key = `${service}:${status}`;
  buckets.set(key, Math.min(1000000, (buckets.get(key) || 0) + Math.min(100, Math.max(1, count))));
}
let flushing = null;
let lastFlush = 0;
export async function flushStatus(db, force = false) {
  if (flushing) return flushing;
  if (!force && Date.now() - lastFlush < 60000) return;
  const entries = [...buckets];
  if (!entries.length) return;
  buckets.clear();
  lastFlush = Date.now();
  flushing = (async () => {
    try {
      const day = new Date().toISOString().slice(0, 10);
      await db.batch(
        entries.map(([key, count]) => {
          const [service, status] = key.split(":");
          return db
            .prepare(
              "INSERT INTO ops_daily (day, service, status, count) VALUES (?, ?, ?, ?) ON CONFLICT(day, service, status) DO UPDATE SET count = count + excluded.count"
            )
            .bind(day, service, Number(status), count);
        })
      );
    } catch {
      // Bounded in-memory retry; analytics must never make the product fail.
      for (const [key, count] of entries) buckets.set(key, Math.min(1000000, (buckets.get(key) || 0) + count));
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
export function alerts(rows, env = {}) {
  const requestThreshold = Math.max(1000, Math.min(10000000, Number(env.OPS_DAILY_REQUEST_WARNING) || 100000));
  const today = new Date().toISOString().slice(0, 10);
  const recent = rows.filter((row) => row.day === today);
  const total = recent.reduce((sum, row) => sum + row.count, 0);
  const errors = recent.filter((row) => row.status >= 500).reduce((sum, row) => sum + row.count, 0);
  const throttled = recent.filter((row) => row.status === 429).reduce((sum, row) => sum + row.count, 0);
  const messages = [];
  if (total > requestThreshold) messages.push("High observed request volume. Check Cloudflare usage and billing.");
  if (errors >= 10 && errors / total > 0.05) messages.push("Service errors exceed 5% of observed requests today.");
  if (throttled >= 100) messages.push("Repeated rate limits. Inspect traffic and Google API quotas.");
  if (recent.some((row) => row.service === "login" && row.status >= 500 && row.count >= 5))
    messages.push("Google sign-in service failures were observed.");
  return messages;
}
export async function readOperations(db, env) {
  await flushStatus(db, true);
  const { results } = await db
    .prepare(
      "SELECT day, service, status, count FROM ops_daily WHERE day >= date('now', '-6 days') ORDER BY day DESC, service, status"
    )
    .all();
  return {
    rows: results,
    alerts: alerts(results, env),
    retentionDays: 30,
    coverage:
      "Best-effort aggregate status counters. Isolate shutdowns can lose buffered counts; these are not billing or quota totals.",
  };
}
