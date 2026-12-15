/** Small server-side helpers shared by the API routes. */

/**
 * Raw upstream error text is useful while developing but must not reach visitors:
 * returns it in development only, undefined in production.
 */
export function devDetail(error: unknown): { detail?: string } {
  if (process.env.NODE_ENV === "production") return {};
  return { detail: error instanceof Error ? error.message : String(error) };
}

/** Best-effort caller IP behind a proxy (Vercel sets x-forwarded-for). */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "unknown";
}

interface Bucket {
  count: number;
  resetAt: number;
}

const globalStore = globalThis as unknown as { __dustStockRate?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (globalStore.__dustStockRate ??= new Map());
const MAX_BUCKETS = 5_000;

/**
 * Makes room when the table is full without wiping everyone's limits: expired buckets go
 * first, then the least-used ones closest to expiry. A flood of one-off junk keys therefore
 * pushes out other junk, not the buckets of visitors (or shared limits) that are in use.
 */
function evictBuckets(now: number): void {
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  if (buckets.size < MAX_BUCKETS) return;
  const victims = [...buckets.entries()]
    .sort((a, b) => a[1].count - b[1].count || a[1].resetAt - b[1].resetAt)
    .slice(0, Math.ceil(MAX_BUCKETS / 10));
  for (const [k] of victims) buckets.delete(k);
}

/**
 * Fixed-window in-memory rate limit. Per server instance (good enough to stop one
 * visitor hammering an upstream API; not a distributed limiter).
 * `cost` lets one request count for more than one unit of a shared budget.
 */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  cost = 1
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (!bucket && buckets.size >= MAX_BUCKETS) evictBuckets(now);
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += cost;
  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?$/i;

/**
 * Public base URL of this deployment, without a trailing slash.
 * 1. NEXT_PUBLIC_APP_URL when it is set to a real (non-localhost) https/http URL.
 * 2. Otherwise the forwarded host (e.g. a Vercel preview URL).
 * 3. Otherwise the request's own origin.
 */
export function publicOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if ((url.protocol === "https:" || url.protocol === "http:") && !LOCAL_HOST.test(url.host)) {
        return url.origin;
      }
    } catch {
      // not a URL: fall through
    }
  }

  const forwardedHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost && /^[a-z0-9.-]+(:\d+)?$/i.test(forwardedHost)) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : LOCAL_HOST.test(forwardedHost)
          ? "http"
          : "https";
    return `${proto}://${forwardedHost}`;
  }
  return new URL(request.url).origin;
}

/**
 * Other addresses this same site is known by: its configured public URL. The Action routes
 * write that address into the links on their cards, so a page viewed somewhere else (a
 * preview address) passes this to the Blink card, which then calls the same path on the
 * address it is being viewed on. NEXT_PUBLIC_APP_URL is public by design; nothing secret here.
 */
export function siteOrigins(): string[] {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!configured) return [];
  try {
    const url = new URL(configured);
    return url.protocol === "https:" || url.protocol === "http:" ? [url.origin] : [];
  } catch {
    return [];
  }
}
