import { readAccountSession } from "./account-sessions.js";
export class AuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.status = status;
  }
}

/**
 * The extension's OAuth client IDs. More than one (comma-separated) lets the Chrome Web Store version, which has
 * its own extension ID and so its own client, and a development copy sign in to the same server.
 * @param {any} env
 */
const clientIds = (env) =>
  [env.GOOGLE_CLIENT_ID, env.GOOGLE_WEB_CLIENT_ID]
    .filter(Boolean)
    .join(",")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

async function googleJson(url, init, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: globalThis.AbortSignal.timeout(10000) });
  } catch {
    throw new AuthError("Google sign-in is temporarily unavailable. Please try again.", 503);
  }
  if (response.status === 429 || response.status >= 500)
    throw new AuthError("Google sign-in is temporarily unavailable. Please try again.", 503);
  if (!response.ok) throw new AuthError("Your Google session expired. Sign in again.");
  try {
    const value = await response.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new AuthError("Google returned an unreadable sign-in response. Please try again.", 503);
  }
}

/** Verify the Google token and derive roles only from server configuration. */
export async function authenticate(request, env, fetchImpl = fetch) {
  if (clientIds(env).length === 0) throw new AuthError("Google sign-in is not configured.", 503);
  const match = /^Bearer ([^\s]+)$/.exec(request.headers.get("Authorization") ?? "");
  if (!match) throw new AuthError("Sign in with Google.");
  const token = match[1];
  if (token.startsWith("sc_session_")) return readAccountSession(token, env);
  const info = await googleJson(
    `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
    {},
    fetchImpl
  );
  if (!clientIds(env).includes(info.aud) || !(Number(info.expires_in) > 0))
    throw new AuthError("Invalid Google session.");
  const user = await googleJson(
    "https://openidconnect.googleapis.com/v1/userinfo",
    { headers: { Authorization: `Bearer ${token}` } },
    fetchImpl
  );
  if (
    !user.sub ||
    typeof user.sub !== "string" ||
    typeof user.email !== "string" ||
    !user.email ||
    user.email_verified !== true ||
    (info.sub && info.sub !== user.sub)
  )
    throw new AuthError("A verified Google account is required.");
  const admins = String(env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  return {
    id: user.sub,
    email: user.email,
    name: typeof user.name === "string" ? user.name : "",
    role: admins.includes(user.email.toLowerCase()) ? "admin" : "user",
  };
}

export function requireAdmin(user) {
  if (user.role !== "admin") throw new AuthError("This account does not have admin access.", 403);
}
