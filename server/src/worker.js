/**
 * GCal Add Event dashboard server. Runs on Cloudflare Workers with D1.
 * Anonymous usage counts are separate from authenticated personal metadata.
 *
 *   POST /v1/ping   { id, version, used }  → 204
 *        Stores the random install ID, the extension version, and today's date
 *        (UTC, set here, not by the client). Never the IP address.
 *   GET  /v1/stats  Google access token + verified admin role → usage totals
 *   GET  /v1/auth/me  Google access token → verified account and role
 *   GET/POST/DELETE /v1/me/events  Google access token → account-scoped metadata
 *        (DELETE with ?id= removes one record, after Undo; without it, the whole history)
 *
 * Every night (cron), daily rows older than RETENTION_DAYS are deleted.
 */

import { authenticate, requireAdmin, AuthError } from "./google-auth.js";

// A version 4 UUID, which is what crypto.randomUUID() makes in the extension.
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;
const MAX_BODY_BYTES = 512;
export const HISTORY_DAYS = 30;
export const RETENTION_DAYS = 90;
const MAX_VERSIONS = 10;
// The most event records kept for one account: the newest ones, which is all the dashboard reads.
export const MAX_ACCOUNT_EVENTS = 5000;

const CORS_HEADERS = {
  // Extensions have their own origins (chrome-extension://<id>), so any origin may call.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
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
 * Deletes an account's records beyond its newest `limit`, so one account can't fill the database.
 * @param {any} db D1 database
 * @param {string} accountId
 * @param {number} [limit]
 */
export function pruneAccountEvents(db, accountId, limit = MAX_ACCOUNT_EVENTS) {
  return db
    .prepare(
      `DELETE FROM account_events WHERE account_id = ? AND id IN (
         SELECT id FROM account_events WHERE account_id = ? ORDER BY added_on DESC, id DESC LIMIT -1 OFFSET ?)`
    )
    .bind(accountId, accountId, limit);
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
  requireAdmin(await authenticate(request, env));
  return json(await readStats(env.DB, new Date()));
}

async function handleAccount(request, env, pathname) {
  const user = await authenticate(request, env);
  if (pathname === "/v1/me/events" && request.method === "DELETE") {
    const id = new URL(request.url).searchParams.get("id");
    if (id !== null) {
      if (!/^[a-zA-Z0-9-]{1,64}$/.test(id)) return json({ error: "Invalid event record." }, 400);
      await env.DB.prepare("DELETE FROM account_events WHERE account_id = ? AND id = ?").bind(user.id, id).run();
      return empty(204);
    }
    await env.DB.prepare("DELETE FROM account_events WHERE account_id = ?").bind(user.id).run();
    return empty(204);
  }
  if (pathname === "/v1/auth/me" && request.method === "GET") return json(user);
  if (pathname === "/v1/me/events" && request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT record FROM account_events WHERE account_id = ? ORDER BY added_on DESC, id DESC LIMIT ?"
    )
      .bind(user.id, MAX_ACCOUNT_EVENTS)
      .all();
    return json(rows.results.map((row) => JSON.parse(row.record)));
  }
  if (pathname === "/v1/me/events" && request.method === "POST") {
    const text = await request.text();
    if (text.length > 2048) return json({ error: "Too large." }, 413);
    let input;
    try {
      input = JSON.parse(text);
    } catch {
      return json({ error: "Not JSON." }, 400);
    }
    const realDay = (value) =>
      typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value;
    if (
      !input ||
      typeof input.id !== "string" ||
      !/^[a-zA-Z0-9-]{1,64}$/.test(input.id) ||
      !realDay(input.eventDate) ||
      !["fitness", "before-lunch", "academic", "social", "work", "other"].includes(input.category) ||
      !["text", "screenshot", "image"].includes(input.inputType)
    )
      return json({ error: "Invalid event record." }, 400);
    const record = {
      id: input.id,
      addedOn: realDay(input.addedOn) ? input.addedOn : utcDay(new Date()),
      eventDate: input.eventDate,
      category: input.category,
      inputType: input.inputType,
    };
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO account_events (account_id, id, added_on, record) VALUES (?, ?, ?, ?) ON CONFLICT(account_id, id) DO NOTHING"
      ).bind(user.id, record.id, record.addedOn, JSON.stringify(record)),
      pruneAccountEvents(env.DB, user.id),
    ]);
    return empty(204);
  }
  return json({ error: "Not found." }, 404);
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
      if (pathname === "/v1/auth/me" || pathname === "/v1/me/events")
        return await handleAccount(request, env, pathname);
      return json({ error: "Not found." }, 404);
    } catch (error) {
      if (error instanceof AuthError) return json({ error: error.message }, error.status);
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
