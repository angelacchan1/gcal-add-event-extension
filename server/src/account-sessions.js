/** Revocable app sessions; only a hash of the bearer token is stored. */
import { AuthError } from "./google-auth.js";
const PREFIX = "sc_session_";
async function hash(token) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}
export function accountRole(email, env) {
  return String(env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .includes(email.toLowerCase())
    ? "admin"
    : "user";
}
export async function createAccountSession(db, user, remember = false, now = Date.now()) {
  const created = await db
    .prepare(
      "INSERT INTO accounts (account_id, created_at) VALUES (?, ?) ON CONFLICT(account_id) DO NOTHING RETURNING account_id"
    )
    .bind(user.id, now)
    .first();
  const token =
    PREFIX + Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, "0")).join("");
  const expiresAt = now + (remember ? 30 * 86400000 : 12 * 3600000);
  await db
    .prepare("INSERT INTO account_sessions (token_hash, account_id, profile, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await hash(token), user.id, JSON.stringify({ id: user.id, email: user.email, name: user.name }), expiresAt)
    .run();
  return { token, user: { ...user, isNewAccount: Boolean(created) }, expiresAt, remember };
}
export async function readAccountSession(token, env, now = Date.now()) {
  if (!/^sc_session_[0-9a-f]{64}$/.test(token)) throw new AuthError("Your session expired. Sign in again.");
  const row = await env.DB.prepare("SELECT profile, expires_at FROM account_sessions WHERE token_hash = ?")
    .bind(await hash(token))
    .first();
  if (!row || row.expires_at <= now) throw new AuthError("Your session expired. Sign in again.");
  const user = JSON.parse(row.profile);
  return { ...user, role: accountRole(user.email, env) };
}
export async function revokeAccountSession(token, env) {
  if (typeof token === "string" && token.startsWith(PREFIX))
    await env.DB.prepare("DELETE FROM account_sessions WHERE token_hash = ?")
      .bind(await hash(token))
      .run();
}
