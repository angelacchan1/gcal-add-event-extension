/** Per-location Cloudflare limits with a bounded, per-isolate fallback for local development. */
const windows = new Map();
const MAX_KEYS = 10000;

export function allowRequest(key, limit, now = Date.now()) {
  const minute = Math.floor(now / 60000);
  const bucket = windows.get(limit) ?? { minute, counts: new Map() };
  if (bucket.minute !== minute) {
    bucket.minute = minute;
    bucket.counts.clear();
  }
  windows.set(limit, bucket);
  if (!bucket.counts.has(key) && bucket.counts.size >= MAX_KEYS) return false;
  const count = (bucket.counts.get(key) ?? 0) + 1;
  bucket.counts.set(key, count);
  return count <= limit;
}

/** Hash connection keys so the rate-limiter binding never receives raw IP addresses. */
export async function connectionKey(request) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return null;
  const bytes = new TextEncoder().encode(`${Math.floor(Date.now() / 60000)}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function limited(binding, key, limit) {
  if (!allowRequest(key, limit)) return true;
  if (!binding) return false;
  // A broken binding must not silently disable protection.
  const result = await binding.limit({ key });
  return !result.success;
}
