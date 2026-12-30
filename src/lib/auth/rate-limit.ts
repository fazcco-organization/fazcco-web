import { eq, lte, sql } from "drizzle-orm";
import { getDb, type FazccoDb } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { RateLimitError } from "@/lib/errors";
import { sha256Hex } from "./tokens";

export type RateLimitOptions = {
  scope: string;
  identifier: string;
  maxRequests: number;
  windowMs: number;
  db?: FazccoDb;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/**
 * Portable MySQL-backed fixed-window rate limiter.
 * Works identically on Vercel serverless functions and Hostinger Node servers with no Redis needed.
 */
export async function checkRateLimit(opts: RateLimitOptions): Promise<RateLimitResult> {
  const db = opts.db ?? getDb();
  const bucketKey = `${opts.scope}:${sha256Hex(opts.identifier.trim().toLowerCase()).slice(0, 40)}`;
  const now = new Date();
  const nextExpiry = new Date(now.getTime() + opts.windowMs);

  await db
    .insert(rateLimits)
    .values({ bucketKey, count: 1, windowExpiresAt: nextExpiry, updatedAt: now })
    .onDuplicateKeyUpdate({
      set: {
        count: sql`IF(window_expires_at <= ${now}, 1, count + 1)`,
        windowExpiresAt: sql`IF(window_expires_at <= ${now}, ${nextExpiry}, window_expires_at)`,
        updatedAt: now,
      },
    });

  const rows = await db.select().from(rateLimits).where(eq(rateLimits.bucketKey, bucketKey)).limit(1);
  const row = rows[0];
  if (!row) {
    return { allowed: true, remaining: Math.max(0, opts.maxRequests - 1), retryAfterSeconds: 0 };
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((row.windowExpiresAt.getTime() - now.getTime()) / 1000));
  if (row.count > opts.maxRequests) {
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  return { allowed: true, remaining: Math.max(0, opts.maxRequests - row.count), retryAfterSeconds: 0 };
}

export async function enforceRateLimit(opts: RateLimitOptions): Promise<void> {
  const res = await checkRateLimit(opts);
  if (!res.allowed) {
    throw new RateLimitError(res.retryAfterSeconds);
  }
}

export const DEFAULT_RATE_LIMIT_CLEANUP_BATCH_SIZE = 500;
export const MAX_RATE_LIMIT_CLEANUP_BATCH_SIZE = 2000;

export type CleanupExpiredRateLimitsOptions = {
  batchSize?: number;
  now?: Date;
  db?: FazccoDb;
};

export type CleanupExpiredRateLimitsResult = {
  deletedCount: number;
  hasMore: boolean;
};

/**
 * Deletes a bounded batch of expired rate-limit buckets using `idx_rate_limits_expires`
 * (`window_expires_at <= now`). Repeated invocations safely drain remaining expired rows
 * without unbounded table locks.
 */
export async function cleanupExpiredRateLimits(
  opts: CleanupExpiredRateLimitsOptions = {},
): Promise<CleanupExpiredRateLimitsResult> {
  const db = opts.db ?? getDb();
  const now = opts.now ?? new Date();
  const batchSize = Math.max(
    1,
    Math.min(
      MAX_RATE_LIMIT_CLEANUP_BATCH_SIZE,
      Math.floor(opts.batchSize ?? DEFAULT_RATE_LIMIT_CLEANUP_BATCH_SIZE),
    ),
  );

  const [result] = await db
    .delete(rateLimits)
    .where(lte(rateLimits.windowExpiresAt, now))
    .limit(batchSize);

  const deletedCount = Number(result?.affectedRows ?? 0);
  return {
    deletedCount,
    hasMore: deletedCount >= batchSize,
  };
}
