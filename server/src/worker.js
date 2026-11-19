/**
 * GCal Add Event dashboard server. Runs on Cloudflare Workers with D1.
 * Anonymous usage counts are separate from authenticated personal metadata.
 *
 *   POST /v1/ping   { id, version, used, features?, os? }  → 204
 *        Stores the random install ID, the extension version, today's date (UTC, set here, not by the
 *        client), which features were used that day (yes/no bits), and the computer's kind. Never the IP.
 *   GET  /v1/stats?days=7|30|90&users=new|returning&os=…&version=…
 *        Google access token + verified admin role → usage totals and product analytics (DAU/MAU,
 *        stickiness, retention cohorts, churn, feature adoption, onboarding funnel, devices, versions)
 *   GET  /v1/auth/me  Google access token → verified account and role
 *   GET/POST/DELETE /v1/me/events  Google access token → account-scoped metadata
 *        (DELETE with ?id= removes one record, after Undo; without it, the whole history)
 *
 * Every night (cron), daily rows older than RETENTION_DAYS are deleted.
 */

import { authenticate, requireAdmin, AuthError } from "./google-auth.js";
import { recordStatus, flushStatus, readOperations } from "./operations.js";
import { allowRequest, connectionKey, limited } from "./rate-limit.js";
import { validateInput, reserveAiRequest, generatePlan } from "./ai-assistant.js";
import { loginConfig, exchangeGoogleCode } from "./google-login.js";
import { revokeAccountSession } from "./account-sessions.js";

// A version 4 UUID, which is what crypto.randomUUID() makes in the extension.
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;
const MAX_BODY_BYTES = 512;
export const HISTORY_DAYS = 30;
export const RETENTION_DAYS = 90;
const MAX_VERSIONS = 10;
// Abuse protection for the open ping endpoint: one browser sends about one ping a day, so 60 a minute from one
// connection is never a real person. Counted in this worker's memory for the current minute only, never stored.
export const PINGS_PER_MINUTE = 60;
const RANGES = [7, 30, 90];
const PLATFORMS = ["mac", "win", "linux", "cros", "other"];
// Must match FEATURES in src/lib/usage-reporter.js.
export const FEATURE_BITS = Object.freeze({
  highlight: 1,
  screenshot: 2,
  image: 4,
  text: 8,
  syllabus: 16,
  oneClick: 32,
  share: 64,
  added: 128,
});
const ALL_FEATURES = 255;
const COHORT_WEEKS = 8;
// Churn compares who was active 31–60 days ago with who's been active in the last 30.
const CHURN_WINDOW_DAYS = 30;
// The most event records kept for one account: the newest ones, which is all the dashboard reads.
export const MAX_ACCOUNT_EVENTS = 5000;

const CORS_HEADERS = {
  // Extensions have their own origins (chrome-extension://<id>), so any origin may call.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Access-Control-Expose-Headers": "Retry-After",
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
/** @param {string} day YYYY-MM-DD → the day `days` later */
const daysAfter = (day, days) => utcDay(new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000));

/**
 * Checks a ping. Returns the clean ping, or null if anything is off.
 * @param {unknown} body
 * @returns {{ id: string, version: string, used: boolean, features: number, os: string } | null}
 */
export function validatePing(body) {
  if (!body || typeof body !== "object") return null;
  const { id, version, used, features, os } = /** @type {Record<string, unknown>} */ (body);
  if (typeof id !== "string" || !INSTALL_ID.test(id)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (used !== undefined && typeof used !== "boolean") return null;
  const bits = /** @type {number} */ (features);
  if (features !== undefined && !(Number.isInteger(bits) && bits >= 0 && bits <= ALL_FEATURES)) return null;
  if (os !== undefined && os !== "" && !PLATFORMS.includes(/** @type {string} */ (os))) return null;
  return {
    id,
    version,
    used: used === true,
    features: /** @type {number} */ (features ?? 0),
    os: /** @type {string} */ (os ?? ""),
  };
}

/** True when the database is from before features and devices were counted (run migrations/0002). */
const isMissingColumn = (error) => /no such column|has no column/i.test(String(error?.message ?? error));

/**
 * Saves one ping: the install (once) and today's row for it.
 * @param {any} db D1 database
 * @param {{ id: string, version: string, used: boolean, features?: number, os?: string }} ping
 * @param {string} day YYYY-MM-DD
 */
export async function recordPing(db, ping, day) {
  const install = () =>
    db
      .prepare("INSERT INTO installs (install_id, first_day) VALUES (?, ?) ON CONFLICT(install_id) DO NOTHING")
      .bind(ping.id, day);
  try {
    await db.batch([
      install(),
      db
        .prepare(
          `INSERT INTO daily (install_id, day, version, used, features, os) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(install_id, day) DO UPDATE SET version = excluded.version, used = MAX(daily.used, excluded.used),
             features = daily.features | excluded.features, os = CASE WHEN excluded.os = '' THEN daily.os ELSE excluded.os END`
        )
        .bind(ping.id, day, ping.version, ping.used ? 1 : 0, ping.features ?? 0, ping.os ?? ""),
    ]);
  } catch (error) {
    if (!isMissingColumn(error)) throw error;
    // The database update hasn't run yet: keep counting users the old way.
    await db.batch([
      install(),
      db
        .prepare(
          `INSERT INTO daily (install_id, day, version, used) VALUES (?, ?, ?, ?)
           ON CONFLICT(install_id, day) DO UPDATE SET version = excluded.version, used = MAX(daily.used, excluded.used)`
        )
        .bind(ping.id, day, ping.version, ping.used ? 1 : 0),
    ]);
  }
}

/**
 * Cleans the dashboard's filters (anything unknown falls back to "all").
 * @param {URLSearchParams | Record<string, string | undefined>} raw
 */
export function parseFilters(raw) {
  const get = (name) => (raw instanceof URLSearchParams ? raw.get(name) : raw?.[name]) ?? "";
  const days = Number(get("days"));
  const version = get("version");
  return {
    days: RANGES.includes(days) ? days : HISTORY_DAYS,
    users: ["new", "returning"].includes(get("users")) ? get("users") : "all",
    os: PLATFORMS.includes(get("os")) ? get("os") : "",
    version: VERSION.test(version) ? version : "",
  };
}

/**
 * SQL that narrows `daily` rows to the chosen devices, version, and new/returning users.
 * @param {{ users: string, os: string, version: string }} filters
 * @param {string} since first day of the range (new users installed on or after it)
 * @param {boolean} withPlatforms false before the database update (os can't be filtered yet)
 */
function activityFilter(filters, since, withPlatforms) {
  const clauses = [];
  const values = [];
  if (filters.os && withPlatforms) {
    clauses.push("daily.os = ?");
    values.push(filters.os);
  }
  if (filters.version) {
    clauses.push("daily.version = ?");
    values.push(filters.version);
  }
  if (filters.users !== "all") {
    clauses.push(
      `daily.install_id IN (SELECT install_id FROM installs WHERE first_day ${filters.users === "new" ? ">=" : "<"} ?)`
    );
    values.push(since);
  }
  return { sql: clauses.map((clause) => ` AND ${clause}`).join(""), values };
}

/** @param {string} day YYYY-MM-DD → the Monday of its week (UTC) */
function weekStart(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return utcDay(date);
}

/**
 * Weekly retention cohorts: installs grouped by the week they arrived, and the share active
 * in each later week. Weeks count from each person's own install day, so a week's share only
 * counts the people who have reached it (someone who installed on Sunday reaches their second
 * week six days after someone who installed on Monday). A week nobody has reached yet is null.
 * @param {Array<{ first_day: string, users: number }>} sizes installs per first day
 * @param {Array<{ first_day: string, week: number, users: number }>} active per first day and week since
 * @param {Date} now
 * @param {number} [weeks]
 */
export function buildRetention(sizes, active, now, weeks = COHORT_WEEKS) {
  const today = utcDay(now);
  const cohorts = new Map();
  const cohortOf = (start) => {
    if (!cohorts.has(start))
      cohorts.set(start, { start, size: 0, reached: Array(weeks).fill(0), counts: Array(weeks).fill(0) });
    return cohorts.get(start);
  };
  for (const row of sizes) {
    const cohort = cohortOf(weekStart(row.first_day));
    cohort.size += row.users;
    for (let week = 0; week < weeks; week += 1) {
      if (daysAfter(row.first_day, 7 * week) <= today) cohort.reached[week] += row.users;
    }
  }
  for (const row of active) {
    const cohort = cohorts.get(weekStart(row.first_day));
    if (cohort && row.week >= 0 && row.week < weeks) cohort.counts[row.week] += row.users;
  }
  const sorted = [...cohorts.values()].sort((a, b) => b.start.localeCompare(a.start));
  const list = sorted.map(({ start, size, reached, counts }) => ({
    start,
    size,
    weeks: counts.map((count, week) => (reached[week] === 0 ? null : Math.round((count / reached[week]) * 100))),
  }));
  /** One week's share across every cohort, counting only the people who have reached that week. */
  const average = (week) => {
    const people = sorted.reduce((sum, cohort) => sum + cohort.reached[week], 0);
    if (people === 0) return null;
    return Math.round((sorted.reduce((sum, cohort) => sum + cohort.counts[week], 0) / people) * 100);
  };
  return { cohorts: list, week1: average(1), week4: average(4) };
}

/**
 * Totals and product analytics for the admin dashboard.
 * @param {any} db D1 database
 * @param {Date} now
 * @param {Partial<ReturnType<typeof parseFilters>>} [rawFilters]
 */
export async function readStats(db, now, rawFilters = {}) {
  const filters = { ...parseFilters({}), ...rawFilters };
  const { days } = filters;
  const today = utcDay(now);
  const since = daysBefore(now, days - 1);
  const sinceDays = (count) => daysBefore(now, count - 1);
  // Before the database update there are no feature or device columns; everything else still works.
  const withPlatforms = await db
    .prepare("SELECT features, os FROM daily LIMIT 1")
    .first()
    .then(
      () => true,
      (error) => {
        if (isMissingColumn(error)) return false;
        throw error;
      }
    );
  const filter = activityFilter(filters, since, withPlatforms);
  const first = (sql, ...values) =>
    db
      .prepare(sql)
      .bind(...values)
      .first();
  const all = async (sql, ...values) =>
    (
      await db
        .prepare(sql)
        .bind(...values)
        .all()
    ).results;
  const activeBetween = (from, to) =>
    first(
      `SELECT COUNT(DISTINCT install_id) AS users FROM daily WHERE used = 1 AND day >= ? AND day <= ?${filter.sql}`,
      from,
      to,
      ...filter.values
    ).then((row) => row?.users ?? 0);

  // The period before this one, to compare against: only when it's still all kept (daily rows
  // older than RETENTION_DAYS are deleted, so the 90 days before the last 90 are mostly gone).
  const previousKept = days * 2 - 1 <= RETENTION_DAYS;
  const [installs, newInstalls, activeToday, active7, active30, activeRange, activePrevious, perDay, versions] =
    await Promise.all([
      first("SELECT COUNT(*) AS users FROM installs").then((row) => row?.users ?? 0),
      first("SELECT COUNT(*) AS users FROM installs WHERE first_day >= ?", since).then((row) => row?.users ?? 0),
      activeBetween(today, today),
      activeBetween(sinceDays(7), today),
      activeBetween(sinceDays(30), today),
      activeBetween(since, today),
      previousKept ? activeBetween(daysBefore(now, days * 2 - 1), daysBefore(now, days)) : null,
      all(
        `SELECT day, COUNT(DISTINCT install_id) AS users FROM daily WHERE used = 1 AND day >= ?${filter.sql} GROUP BY day`,
        since,
        ...filter.values
      ),
      all(
        `SELECT version, COUNT(DISTINCT install_id) AS users FROM daily WHERE day >= ?${filter.sql}
         GROUP BY version ORDER BY users DESC, version DESC LIMIT ?`,
        since,
        ...filter.values,
        MAX_VERSIONS
      ),
    ]);

  // Churn: active 31–60 days ago, but not in the last 30 days.
  const churnRow = await first(
    `SELECT COUNT(*) AS base, SUM(CASE WHEN recent.install_id IS NULL THEN 1 ELSE 0 END) AS churned
     FROM (SELECT DISTINCT install_id FROM daily WHERE used = 1 AND day >= ? AND day <= ?${filter.sql}) AS earlier
     LEFT JOIN (SELECT DISTINCT install_id FROM daily WHERE used = 1 AND day >= ?${filter.sql}) AS recent
       ON recent.install_id = earlier.install_id`,
    daysBefore(now, CHURN_WINDOW_DAYS * 2 - 1),
    daysBefore(now, CHURN_WINDOW_DAYS),
    ...filter.values,
    sinceDays(CHURN_WINDOW_DAYS),
    ...filter.values
  );

  // Retention: installs from the last 8 weeks (their first day's row carries the device and version).
  const cohortSince = weekStart(daysBefore(now, (COHORT_WEEKS - 1) * 7));
  const cohortFilter = activityFilter({ ...filters, users: "all" }, since, withPlatforms);
  const [cohortSizes, cohortActive] = await Promise.all([
    all(
      `SELECT installs.first_day AS first_day, COUNT(DISTINCT installs.install_id) AS users
       FROM installs JOIN daily ON daily.install_id = installs.install_id AND daily.day = installs.first_day
       WHERE installs.first_day >= ?${cohortFilter.sql} GROUP BY installs.first_day`,
      cohortSince,
      ...cohortFilter.values
    ),
    all(
      `SELECT installs.first_day AS first_day,
              CAST((julianday(daily.day) - julianday(installs.first_day)) / 7 AS INTEGER) AS week,
              COUNT(DISTINCT installs.install_id) AS users
       FROM installs JOIN daily ON daily.install_id = installs.install_id AND daily.used = 1
       WHERE installs.first_day >= ?${cohortFilter.sql} GROUP BY installs.first_day, week`,
      cohortSince,
      ...cohortFilter.values
    ),
  ]);

  let features = [];
  let funnel = [];
  let platforms = [];
  if (withPlatforms) {
    const bitColumns = Object.entries(FEATURE_BITS)
      .map(([name, bit]) => `COUNT(DISTINCT CASE WHEN (features & ${bit}) != 0 THEN install_id END) AS ${name}`)
      .join(", ");
    const [featureRow, funnelRow, platformRows] = await Promise.all([
      first(`SELECT ${bitColumns} FROM daily WHERE used = 1 AND day >= ?${filter.sql}`, since, ...filter.values),
      first(
        `SELECT COUNT(*) AS installed, SUM(active_days > 0) AS tried,
                SUM(active_days > 0 AND added = 1) AS added,
                SUM(active_days > 1 AND added = 1) AS returned,
                SUM(active_days > 1 AND added = 1 AND one_click = 1) AS one_click
         FROM (SELECT installs.install_id,
                      COUNT(DISTINCT CASE WHEN daily.used = 1 THEN daily.day END) AS active_days,
                      MAX(CASE WHEN (daily.features & ${FEATURE_BITS.added}) != 0 THEN 1 ELSE 0 END) AS added,
                      MAX(CASE WHEN (daily.features & ${FEATURE_BITS.oneClick}) != 0 THEN 1 ELSE 0 END) AS one_click
               FROM installs JOIN daily ON daily.install_id = installs.install_id
               WHERE installs.first_day >= ?${cohortFilter.sql} GROUP BY installs.install_id)`,
        since,
        ...cohortFilter.values
      ),
      all(
        `SELECT os, COUNT(DISTINCT install_id) AS users FROM daily WHERE day >= ?${filter.sql} GROUP BY os ORDER BY users DESC`,
        since,
        ...filter.values
      ),
    ]);
    features = Object.keys(FEATURE_BITS)
      .filter((name) => name !== "added")
      .map((name) => ({ id: name, users: featureRow?.[name] ?? 0 }));
    funnel = [
      { id: "installed", users: funnelRow?.installed ?? 0 },
      { id: "tried", users: funnelRow?.tried ?? 0 },
      { id: "added", users: funnelRow?.added ?? 0 },
      { id: "returned", users: funnelRow?.returned ?? 0 },
      { id: "oneClick", users: funnelRow?.one_click ?? 0 },
    ];
    platforms = platformRows.map((row) => ({ os: row.os || "unknown", users: row.users }));
  }

  // The choices for the dashboard's filters come from the whole range, whatever is filtered.
  const [versionOptions, platformOptions] = await Promise.all([
    all("SELECT DISTINCT version FROM daily WHERE day >= ? ORDER BY version DESC LIMIT ?", since, MAX_VERSIONS),
    withPlatforms
      ? all("SELECT DISTINCT os FROM daily WHERE day >= ? AND os != '' ORDER BY os", since)
      : Promise.resolve([]),
  ]);

  const usersByDay = new Map(perDay.map((row) => [row.day, row.users]));
  const byDay = Array.from({ length: days }, (_, index) => {
    const day = daysBefore(now, days - 1 - index);
    return { day, users: usersByDay.get(day) ?? 0 };
  });
  const dauAverage = Math.round((byDay.reduce((sum, entry) => sum + entry.users, 0) / days) * 10) / 10;
  // Stickiness always compares the same 30-day population and window. Do not
  // divide a rounded 7/90-day average by MAU: it distorts the percentage.
  const monthlyUserDays = await first(
    `SELECT COUNT(*) AS user_days FROM daily WHERE used = 1 AND day >= ? AND day <= ?${filter.sql}`,
    sinceDays(30),
    today,
    ...filter.values
  );
  const monthlyDailyAverage = (monthlyUserDays?.user_days ?? 0) / 30;
  const churnBase = churnRow?.base ?? 0;
  return {
    today,
    filters,
    needsUpdate: !withPlatforms,
    installs,
    newInstalls,
    activeToday,
    active7,
    active30,
    activeRange,
    activePrevious,
    dauAverage,
    // DAU/MAU: how many of the month's users come back on a typical day.
    stickiness: active30 > 0 ? Math.round((monthlyDailyAverage / active30) * 100) : null,
    churn: {
      base: churnBase,
      churned: churnRow?.churned ?? 0,
      rate: churnBase > 0 ? Math.round(((churnRow?.churned ?? 0) / churnBase) * 100) : null,
    },
    retention: buildRetention(cohortSizes, cohortActive, now),
    features,
    funnel,
    platforms,
    // Every day of the window, oldest first, with zeros where nobody used it.
    byDay,
    versions: versions.map((row) => ({ version: row.version, users: row.users })),
    options: {
      versions: versionOptions.map((row) => row.version),
      platforms: platformOptions.map((row) => row.os),
    },
  };
}

/**
 * Deletes daily rows older than RETENTION_DAYS. Installs stay (they hold no dates of use).
 * @param {any} db
 * @param {Date} now
 */
export async function pruneOldRows(db, now) {
  await db.prepare("DELETE FROM daily WHERE day < ?").bind(daysBefore(now, RETENTION_DAYS)).run();
  await db.prepare("DELETE FROM ai_daily_usage WHERE day < ?").bind(daysBefore(now, 7)).run();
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

function tooMany() {
  const response = json({ error: "Too many requests. Try again in a minute." }, 429);
  response.headers.set("Retry-After", "60");
  return response;
}

/** Bound actual bytes, including chunked bodies without Content-Length. */
async function readLimitedBody(request, maximum) {
  if (Number(request.headers.get("Content-Length")) > maximum) throw new AuthError("Too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maximum) {
        await reader.cancel();
        throw new AuthError("Too large.", 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

/**
 * Whether one more ping from this connection fits in the current minute's limit.
 * @param {string} connection the connecting address (held in memory for this minute only)
 * @param {number} [now]
 */
export function allowPing(connection, now = Date.now()) {
  return !connection || allowRequest(`ping:${connection}`, PINGS_PER_MINUTE, now);
}

/**
 * @param {Request} request
 * @param {any} env
 */
async function handlePing(request, env) {
  const connection = await connectionKey(request);
  if (connection && (await limited(env.PING_LIMITER, `ping:${connection}`, 60))) return tooMany();
  const text = await readLimitedBody(request, MAX_BODY_BYTES);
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
  const user = await authenticate(request, env);
  requireAdmin(user);
  if (await limited(env.ACCOUNT_LIMITER, `stats:${user.id}`, 600)) return tooMany();
  return json(await readStats(env.DB, new Date(), parseFilters(new URL(request.url).searchParams)));
}

async function handleAccount(request, env, pathname) {
  const user = await authenticate(request, env);
  if (await limited(env.ACCOUNT_LIMITER, `account:${user.id}`, 600)) return tooMany();
  if (pathname === "/v1/me/account" && request.method === "DELETE") {
    let confirmation;
    try {
      confirmation = JSON.parse(await readLimitedBody(request, 1000));
    } catch {
      throw new AuthError("Type DELETE to confirm account deletion.", 400);
    }
    if (confirmation?.confirm !== "DELETE") throw new AuthError("Type DELETE to confirm account deletion.", 400);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM account_events WHERE account_id = ?").bind(user.id),
      env.DB.prepare("UPDATE ai_daily_usage SET account_id = ? WHERE account_id = ?").bind(
        `deleted:${crypto.randomUUID()}`,
        user.id
      ),
      env.DB.prepare("DELETE FROM account_sessions WHERE account_id = ?").bind(user.id),
      env.DB.prepare("DELETE FROM accounts WHERE account_id = ?").bind(user.id),
    ]);
    return empty(204);
  }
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
    const text = await readLimitedBody(request, 2048);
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
      !["text", "screenshot", "image", "syllabus", "calendar-file"].includes(input.inputType)
    )
      return json({ error: "Invalid event record." }, 400);
    const record = {
      id: input.id,
      addedOn: realDay(input.addedOn) ? input.addedOn : utcDay(new Date()),
      eventDate: input.eventDate,
      category: input.category === "before-lunch" ? "other" : input.category,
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

const worker = {
  /**
   * @param {Request} request
   * @param {any} env
   */
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS") return empty(204);
    try {
      if (
        [
          "/v1/auth/me",
          "/v1/auth/config",
          "/v1/auth/exchange",
          "/v1/auth/logout",
          "/v1/me/events",
          "/v1/me/account",
          "/v1/ai/status",
          "/v1/stats",
          "/v1/ops",
          "/v1/health",
          "/v1/service-status",
          "/v1/ai/plan",
        ].includes(pathname)
      ) {
        const connection = await connectionKey(request);
        if (connection && (await limited(env.REQUEST_LIMITER, `auth:${connection}`, 600))) return tooMany();
      }
      if (pathname === "/v1/auth/logout" && request.method === "POST") {
        await revokeAccountSession((request.headers.get("Authorization") || "").replace(/^Bearer /, ""), env);
        return empty(204);
      }
      if (pathname === "/v1/auth/config" && request.method === "GET") return json(loginConfig(env));
      if (pathname === "/v1/auth/exchange" && request.method === "POST") {
        let body;
        try {
          body = JSON.parse(await readLimitedBody(request, 12000));
        } catch (error) {
          if (error instanceof AuthError) throw error;
          throw new AuthError("Invalid Google sign-in request.", 400);
        }
        return json(await exchangeGoogleCode(body, env));
      }
      if (pathname === "/v1/ai/status" && request.method === "GET") {
        const user = await authenticate(request, env);
        const allowed = String(env.AI_ALLOWED_EMAILS || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const permitted = !allowed.length || allowed.includes(user.email.toLowerCase());
        const available = permitted && Boolean(env.GEMINI_API_KEY);
        return json({
          available,
          preview: allowed.length > 0,
          message: !permitted
            ? "AI is in a limited preview for selected accounts. Calendar-file import is available to everyone."
            : !available
              ? "AI is not enabled yet. Local import is available."
              : "AI proposals are available. Review all details before saving.",
        });
      }
      if (pathname === "/v1/ai/plan" && request.method === "POST") {
        const user = await authenticate(request, env);
        const allowed = String(env.AI_ALLOWED_EMAILS || "")
          .split(",")
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean);
        if (allowed.length && !allowed.includes(user.email.toLowerCase()))
          throw new AuthError(
            "AI assistance is currently in a limited preview. Calendar-file import is available to everyone.",
            403
          );
        if (await limited(env.AI_LIMITER, `ai:${user.id}`, 5)) return tooMany();
        if (!env.GEMINI_API_KEY)
          throw new AuthError(
            "AI assistance is not enabled on this server yet. Calendar-file import is still available.",
            503
          );
        let body;
        try {
          body = JSON.parse(await readLimitedBody(request, 8100000));
        } catch (error) {
          if (error instanceof AuthError) throw error;
          throw new AuthError("Not valid JSON.", 400);
        }
        const input = validateInput(body);
        await reserveAiRequest(env.DB, user.id, env);
        return json(await generatePlan(input, env));
      }
      if (pathname === "/v1/ops" && request.method === "GET") {
        const user = await authenticate(request, env);
        requireAdmin(user);
        if (await limited(env.ACCOUNT_LIMITER, `ops:${user.id}`, 60)) return tooMany();
        return json(await readOperations(env.DB, env));
      }
      if (pathname === "/v1/health" && request.method === "GET") {
        if (await limited(env.REQUEST_LIMITER, "health-probe", 60)) return tooMany();
        await env.DB.prepare("SELECT 1 AS healthy").first();
        return json({ ok: true });
      }
      if (pathname === "/v1/service-status" && request.method === "POST") {
        const user = await authenticate(request, env);
        if (await limited(env.ACCOUNT_LIMITER, `health:${user.id}`, 20)) return tooMany();
        const text = await readLimitedBody(request, 256);
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          return json({ error: "Invalid service status." }, 400);
        }
        if (
          !body ||
          Object.keys(body).some((key) => !["service", "status"].includes(key)) ||
          body.service !== "calendar" ||
          ![400, 401, 403, 404, 409, 412, 429, 500, 502, 503, 504].includes(body.status)
        )
          return json({ error: "Invalid service status." }, 400);
        recordStatus("calendar", body.status);
        return empty(204);
      }
      if (pathname === "/v1/ping" && request.method === "POST") return await handlePing(request, env);
      if (pathname === "/v1/stats" && request.method === "GET") return await handleStats(request, env);
      if (pathname === "/v1/auth/me" || pathname === "/v1/me/events" || pathname === "/v1/me/account")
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
    await env.DB.prepare("DELETE FROM account_sessions WHERE expires_at <= ?").bind(Date.now()).run();
    await env.DB.prepare("DELETE FROM ops_daily WHERE day < date('now', '-30 days')").run();
    await flushStatus(env.DB, true);
  },
};
export default {
  async fetch(request, env, context) {
    const response = await worker.fetch(request, env);
    const path = new URL(request.url).pathname;
    if (
      request.method !== "OPTIONS" &&
      ["/v1/auth/me", "/v1/me/events", "/v1/stats", "/v1/ping", "/v1/health"].includes(path)
    ) {
      recordStatus(path === "/v1/auth/me" ? "login" : "worker", response.status);
      context?.waitUntil(flushStatus(env.DB));
    }
    return response;
  },
  scheduled: worker.scheduled,
};
