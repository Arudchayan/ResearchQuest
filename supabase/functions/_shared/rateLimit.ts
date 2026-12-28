/**
 * Request limits for the edge functions.
 *
 * The count that matters lives in the database (`consume_request_limit`), so a
 * limit holds however many instances serve a caller. Each instance also counts for
 * itself. That turns away a caller known to be over the limit without asking the
 * database, and it is what remains when the database cannot answer, for example
 * because a function was deployed before its migration.
 */

interface Bucket {
  timestamps: number[];
  windowMs: number;
  /** The database refused this caller until then. */
  blockedUntil: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

/** Counts one request in the database; null when no shared count is available. */
export type SharedLimits = (
  key: string,
  limit: number,
  windowMs: number,
) => Promise<{ allowed: boolean; remaining: number; resetAt: number } | null>;

/** The one supabase-js call this needs, so tests load no remote module. */
interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): {
    abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }>;
  };
}

const SWEEP_EVERY_CHECKS = 100;
const DATABASE_TIMEOUT_MS = 1_500;
/** How long an instance counts alone before it asks the database again. */
const DATABASE_RETRY_MS = 30_000;

const buckets = new Map<string, Bucket>();
let checkCount = 0;
let databaseRetryAt = 0;

/** This instance's view of `key`, without counting a request. */
function peekRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);
  const recent = bucket?.timestamps.filter((t) => t > now - windowMs) ?? [];
  if (bucket && bucket.blockedUntil > now) {
    return { allowed: false, limit, remaining: 0, resetAt: bucket.blockedUntil };
  }
  const allowed = recent.length < limit;
  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - recent.length),
    resetAt: (allowed ? now : recent[0]) + windowMs,
  };
}

/** Counts a request on this instance only. */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  checkCount += 1;
  if (checkCount % SWEEP_EVERY_CHECKS === 0) sweepExpiredBuckets(now);

  const result = peekRateLimit(key, limit, windowMs);
  if (!result.allowed) return result;
  const timestamps = buckets.get(key)?.timestamps.filter((t) => t > now - windowMs) ?? [];
  buckets.set(key, { timestamps: [...timestamps, now], windowMs, blockedUntil: 0 });
  return { ...result, remaining: result.remaining - 1 };
}

/** Counts a request against a limit shared by every instance. */
export async function consumeRateLimit(
  shared: SharedLimits,
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const local = checkRateLimit(key, limit, windowMs);
  if (!local.allowed) return local;
  const count = await shared(key, limit, windowMs);
  if (!count) return local;
  const bucket = buckets.get(key);
  if (!count.allowed && bucket) bucket.blockedUntil = count.resetAt;
  return { limit, ...count };
}

interface DatabaseCount {
  allowed: boolean;
  remaining: number;
  reset_after_seconds: number;
}

function isCount(data: unknown): data is DatabaseCount {
  const count = data as Partial<DatabaseCount> | null;
  return typeof count?.allowed === "boolean" && Number.isFinite(count.remaining) &&
    Number.isFinite(count.reset_after_seconds);
}

/** Shared limits kept in the database that `connect` returns a service client for. */
export function databaseLimits(connect: () => RpcClient): SharedLimits {
  return async (key, limit, windowMs) => {
    if (Date.now() < databaseRetryAt) return null;
    try {
      const { data, error } = await connect()
        .rpc("consume_request_limit", {
          p_key: key,
          p_limit: limit,
          p_window_seconds: Math.ceil(windowMs / 1000),
        })
        .abortSignal(AbortSignal.timeout(DATABASE_TIMEOUT_MS));
      if (error) throw error;
      if (!isCount(data)) throw new Error("unexpected answer from consume_request_limit");
      return {
        allowed: data.allowed,
        remaining: data.remaining,
        resetAt: Date.now() + data.reset_after_seconds * 1000,
      };
    } catch (error) {
      databaseRetryAt = Date.now() + DATABASE_RETRY_MS;
      const cause = (error as { code?: unknown } | null)?.code;
      console.warn(JSON.stringify({
        event: "shared_limits_unavailable",
        cause_code: typeof cause === "string" ? cause : null,
      }));
      return null;
    }
  };
}

/**
 * Whole seconds until the active window frees a slot. Rounded up, so a caller
 * that waits this long never lands inside the same window.
 */
export function retryAfterSeconds(
  result: RateLimitResult,
  now = Date.now(),
): number {
  return Math.max(1, Math.ceil((result.resetAt - now) / 1000));
}

/** Headers for a throttled (429) response. Both fields name the same moment. */
export function throttledHeaders(
  result: RateLimitResult,
  now = Date.now(),
): Record<string, string> {
  return {
    ...rateLimitHeaders(result),
    "Retry-After": String(retryAfterSeconds(result, now)),
  };
}

export function rateLimitHeaders(
  result: RateLimitResult,
): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  };
}

function sweepExpiredBuckets(now: number): void {
  for (const [key, bucket] of buckets) {
    const newest = bucket.timestamps.at(-1) ?? 0;
    if (newest <= now - bucket.windowMs && bucket.blockedUntil <= now) buckets.delete(key);
  }
}

/** Test helper: forget everything this instance has counted. */
export function _resetRateLimits(): void {
  buckets.clear();
  checkCount = 0;
  databaseRetryAt = 0;
}
