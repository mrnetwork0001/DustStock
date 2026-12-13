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
 * Fixed-window in-memory rate limit. Per server instance (good enough to stop one
 * visitor hammering an upstream API; not a distributed limiter).
 */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      if (buckets.size >= MAX_BUCKETS) buckets.clear();
    }
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}
