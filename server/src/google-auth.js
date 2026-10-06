export class AuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.status = status;
  }
}

/** Verify the Google token and derive roles only from server configuration. */
export async function authenticate(request, env, fetchImpl = fetch) {
  if (!env.GOOGLE_CLIENT_ID) throw new AuthError("Google sign-in is not configured.", 503);
  const match = /^Bearer ([^\s]+)$/.exec(request.headers.get("Authorization") ?? "");
  if (!match) throw new AuthError("Sign in with Google.");
  const token = match[1];
  const infoResponse = await fetchImpl(
    `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
    { signal: globalThis.AbortSignal.timeout(10000) }
  );
  if (!infoResponse.ok) throw new AuthError("Your Google session expired. Sign in again.");
  const info = await infoResponse.json();
  if (info.aud !== env.GOOGLE_CLIENT_ID || !(Number(info.expires_in) > 0))
    throw new AuthError("Invalid Google session.");
  const response = await fetchImpl("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
    signal: globalThis.AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new AuthError("Couldn't verify your Google account.");
  const user = await response.json();
  if (
    !user.sub ||
    typeof user.sub !== "string" ||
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
