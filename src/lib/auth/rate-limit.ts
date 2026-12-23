import { eq, sql } from "drizzle-orm";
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
