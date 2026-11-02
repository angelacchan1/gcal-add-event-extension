/** Explicit Google account selection. OAuth secrets never leave the Worker. */
import { authenticate, AuthError } from "./google-auth.js";

import { createAccountSession } from "./account-sessions.js";

export function loginConfig(env) {
  if (!env.GOOGLE_WEB_CLIENT_ID || !env.GOOGLE_WEB_CLIENT_SECRET)
    throw new AuthError("Google account selection needs server setup. See GOOGLE-ACCOUNT-CHOOSER-SETUP.md.", 503);
  return { clientId: env.GOOGLE_WEB_CLIENT_ID };
}

export async function exchangeGoogleCode(body, env, fetchImpl = fetch) {
  const { clientId } = loginConfig(env);
  const ids = String(env.GOOGLE_EXTENSION_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[a-p]{32}$/.test(id));
  if (
    !body ||
    typeof body.code !== "string" ||
    !body.code ||
    body.code.length > 4096 ||
    typeof body.verifier !== "string" ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(body.verifier) ||
    !ids.some((id) => body.redirectUri === `https://${id}.chromiumapp.org/google`)
  )
    throw new AuthError("Invalid Google sign-in callback.", 400);
  let response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: env.GOOGLE_WEB_CLIENT_SECRET,
        code: body.code,
        code_verifier: body.verifier,
        redirect_uri: body.redirectUri,
        grant_type: "authorization_code",
      }),
      signal: globalThis.AbortSignal.timeout(10000),
    });
  } catch {
    throw new AuthError("Google sign-in is temporarily unavailable. Try again.", 503);
  }
  if (!response.ok)
    throw new AuthError("Google could not complete sign-in. Try signing in again.", response.status >= 500 ? 503 : 400);
  const result = await response.json().catch(() => null);
  if (
    !result ||
    typeof result.access_token !== "string" ||
    !result.access_token ||
    typeof result.token_type !== "string" ||
    result.token_type.toLowerCase() !== "bearer"
  )
    throw new AuthError("Google returned an incomplete sign-in response.", 502);
  const user = await authenticate(
    new Request("https://account.internal", {
      headers: { Authorization: `Bearer ${result.access_token}` },
    }),
    env,
    fetchImpl
  );
  return createAccountSession(env.DB, user, body.remember === true);
}
