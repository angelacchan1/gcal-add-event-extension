/**
 * GCal Add Event usage server: counts installs and active users without
 * knowing who they are. Runs on Cloudflare Workers with a D1 (SQLite) database.
 *
 *   POST /v1/ping   { id, version, used }  → 204
 *        Stores the random install ID, the extension version, and today's date
 *        (UTC, set here, not by the client). Never the IP address.
 *   GET  /v1/stats  Authorization: Bearer <STATS_TOKEN>  → totals for the admin dashboard
 *
 * Every night (cron), daily rows older than RETENTION_DAYS are deleted.
 */

// A version 4 UUID, which is what crypto.randomUUID() makes in the extension.
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;
const MAX_BODY_BYTES = 512;
export const HISTORY_DAYS = 30;
export const RETENTION_DAYS = 90;
const MAX_VERSIONS = 10;

const CORS_HEADERS = {
  // Extensions have their own origins (chrome-extension://<id>), so any origin may call.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

/**
 * @param {unknown} body
 * @param {number} status
 */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** @param {number} status */
const empty = (status) => new Response(null, { status, headers: CORS_HEADERS });

/** @param {Date} date → "YYYY-MM-DD" in UTC */
export const utcDay = (date) => date.toISOString().slice(0, 10);

/**
 * @param {Date} date
 * @param {number} days
 */
const daysBefore = (date, days) => utcDay(new Date(date.getTime() - days * 86_400_000));

/**
 * Checks a ping. Returns the clean ping, or null if anything is off.
 * @param {unknown} body
 * @returns {{ id: string, version: string, used: boolean } | null}
 */
export function validatePing(body) {
  if (!body || typeof body !== "object") return null;
  const { id, version, used } = /** @type {Record<string, unknown>} */ (body);
  if (typeof id !== "string" || !INSTALL_ID.test(id)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (used !== undefined && typeof used !== "boolean") return null;
  return { id, version, used: used === true };
}

/**
 * Compares two secrets without leaking how much of them matched.
 * @param {string} given
 * @param {string} expected
 */
export function sameSecret(given, expected) {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

/**
 * Saves one ping: the install (once) and today's row for it.
 * @param {any} db D1 database
 * @param {{ id: string, version: string, used: boolean }} ping
 * @param {string} day YYYY-MM-DD
 */
export async function recordPing(db, ping, day) {
  await db.batch([
    db
      .prepare("INSERT INTO installs (install_id, first_day) VALUES (?, ?) ON CONFLICT(install_id) DO NOTHING")
      .bind(ping.id, day),
    db
      .prepare(
        `INSERT INTO daily (install_id, day, version, used) VALUES (?, ?, ?, ?)
         ON CONFLICT(install_id, day) DO UPDATE SET version = excluded.version, used = MAX(daily.used, excluded.used)`
      )
      .bind(ping.id, day, ping.version, ping.used ? 1 : 0),
  ]);
}

/**
 * Totals for the admin dashboard.
 * @param {any} db D1 database
 * @param {Date} now
 */
export async function readStats(db, now) {
  const today = utcDay(now);
  const since = (days) => daysBefore(now, days - 1);
  const activeSince = (day) =>
    db.prepare("SELECT COUNT(DISTINCT install_id) AS users FROM daily WHERE used = 1 AND day >= ?").bind(day).first();

  const [installs, newInstalls, activeToday, active7, active30, perDay, versions] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS users FROM installs").first(),
    db.prepare("SELECT COUNT(*) AS users FROM installs WHERE first_day >= ?").bind(since(HISTORY_DAYS)).first(),
    activeSince(today),
    activeSince(since(7)),
    activeSince(since(HISTORY_DAYS)),
    db
      .prepare("SELECT day, COUNT(DISTINCT install_id) AS users FROM daily WHERE used = 1 AND day >= ? GROUP BY day")
      .bind(since(HISTORY_DAYS))
      .all(),
    db
      .prepare(
        `SELECT version, COUNT(DISTINCT install_id) AS users FROM daily WHERE day >= ?
         GROUP BY version ORDER BY users DESC, version DESC LIMIT ?`
      )
      .bind(since(HISTORY_DAYS), MAX_VERSIONS)
      .all(),
  ]);

  const usersByDay = new Map(perDay.results.map((row) => [row.day, row.users]));
  return {
    today,
    installs: installs?.users ?? 0,
    newInstalls: newInstalls?.users ?? 0,
    activeToday: activeToday?.users ?? 0,
    active7: active7?.users ?? 0,
    active30: active30?.users ?? 0,
    // Every day of the window, oldest first, with zeros where nobody used it.
    byDay: Array.from({ length: HISTORY_DAYS }, (_, index) => {
      const day = daysBefore(now, HISTORY_DAYS - 1 - index);
      return { day, users: usersByDay.get(day) ?? 0 };
    }),
    versions: versions.results.map((row) => ({ version: row.version, users: row.users })),
  };
}

/**
 * Deletes daily rows older than RETENTION_DAYS. Installs stay (they hold no dates of use).
 * @param {any} db
 * @param {Date} now
 */
export async function pruneOldRows(db, now) {
  await db.prepare("DELETE FROM daily WHERE day < ?").bind(daysBefore(now, RETENTION_DAYS)).run();
}

/**
 * @param {Request} request
 * @param {any} env
 */
async function handlePing(request, env) {
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > MAX_BODY_BYTES) return json({ error: "Too large." }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: "Too large." }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "Not JSON." }, 400);
  }
  const ping = validatePing(body);
  if (!ping) return json({ error: "Not a valid ping." }, 400);
  await recordPing(env.DB, ping, utcDay(new Date()));
  return empty(204);
}

/**
 * @param {Request} request
 * @param {any} env
 */
async function handleStats(request, env) {
  if (!env.STATS_TOKEN) return json({ error: "The stats token isn't set up on the server." }, 503);
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !sameSecret(token, env.STATS_TOKEN)) return json({ error: "Wrong admin token." }, 401);
  return json(await readStats(env.DB, new Date()));
}

export default {
  /**
   * @param {Request} request
   * @param {any} env
   */
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS") return empty(204);
    try {
      if (pathname === "/v1/ping" && request.method === "POST") return await handlePing(request, env);
      if (pathname === "/v1/stats" && request.method === "GET") return await handleStats(request, env);
      return json({ error: "Not found." }, 404);
    } catch {
      // Don't echo internals (or anything from the request) back.
      return json({ error: "Something went wrong." }, 500);
    }
  },

  /**
   * Nightly clean-up (see [triggers] in wrangler.toml).
   * @param {unknown} _event
   * @param {any} env
   */
  async scheduled(_event, env) {
    await pruneOldRows(env.DB, new Date());
  },
};
