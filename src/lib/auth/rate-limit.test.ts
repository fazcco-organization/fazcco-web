import { describe, expect, it } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { RateLimitError } from "@/lib/errors";
import {
  checkRateLimit,
  cleanupExpiredRateLimits,
  DEFAULT_RATE_LIMIT_CLEANUP_BATCH_SIZE,
  enforceRateLimit,
  MAX_RATE_LIMIT_CLEANUP_BATCH_SIZE,
} from "./rate-limit";

type BucketRow = {
  bucketKey: string;
  count: number;
  windowExpiresAt: Date;
  updatedAt: Date;
};

function createFakeRateLimitDb(initialRows: BucketRow[] = []) {
  const rows = [...initialRows];
  let lastDeleteLimit: number | null = null;
  let lastWhereCutoff: Date | null = null;

  function extractCutoff(whereArg: unknown): Date | null {
    const chunks = (whereArg as { queryChunks?: unknown[] } | undefined)?.queryChunks;
    if (!Array.isArray(chunks)) return null;
    for (const chunk of chunks) {
      if (chunk && typeof chunk === "object" && "value" in chunk) {
        const val = (chunk as { value: unknown }).value;
        if (val instanceof Date) return val;
        if (typeof val === "string") {
          const parsed = new Date(val);
          if (!Number.isNaN(parsed.getTime())) return parsed;
        }
      }
    }
    return null;
  }

  const db = {
    delete: () => ({
      where: (whereArg: unknown) => {
        lastWhereCutoff = extractCutoff(whereArg);
        return {
          limit: async (limitVal: number) => {
            lastDeleteLimit = limitVal;
            const cutoff = lastWhereCutoff ?? new Date();
            let deleted = 0;
            for (let i = rows.length - 1; i >= 0 && deleted < limitVal; i--) {
              const row = rows[i];
              if (row && row.windowExpiresAt.getTime() <= cutoff.getTime()) {
                rows.splice(i, 1);
                deleted++;
              }
            }
            return [{ affectedRows: deleted }];
          },
        };
      },
    }),
    insert: () => ({
      values: (vals: BucketRow) => ({
        onDuplicateKeyUpdate: async () => {
          const existing = rows.find((r) => r.bucketKey === vals.bucketKey);
          const now = vals.updatedAt;
          if (!existing) {
            rows.push({ ...vals });
          } else if (existing.windowExpiresAt.getTime() <= now.getTime()) {
            existing.count = 1;
            existing.windowExpiresAt = vals.windowExpiresAt;
            existing.updatedAt = now;
          } else {
            existing.count += 1;
            existing.updatedAt = now;
          }
        },
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            const last = rows[rows.length - 1];
            return last ? [last] : [];
          },
        }),
      }),
    }),
  } as unknown as FazccoDb;

  return {
    db,
    rows,
    getLastDeleteLimit: () => lastDeleteLimit,
  };
}

describe("rate-limit cleanup & enforcement", () => {
  it("deletes only expired rows and leaves active rows untouched", async () => {
    const now = new Date("2026-12-30T02:00:00.000Z");
    const fake = createFakeRateLimitDb([
      { bucketKey: "expired:1", count: 3, windowExpiresAt: new Date("2026-12-30T01:50:00.000Z"), updatedAt: now },
      { bucketKey: "expired:boundary", count: 1, windowExpiresAt: new Date("2026-12-30T02:00:00.000Z"), updatedAt: now },
      { bucketKey: "active:1", count: 2, windowExpiresAt: new Date("2026-12-30T02:05:00.000Z"), updatedAt: now },
    ]);

    const result = await cleanupExpiredRateLimits({ db: fake.db, now });

    expect(result).toEqual({ deletedCount: 2, hasMore: false });
    expect(fake.getLastDeleteLimit()).toBe(DEFAULT_RATE_LIMIT_CLEANUP_BATCH_SIZE);
    expect(fake.rows.map((r) => r.bucketKey)).toEqual(["active:1"]);
  });

  it("respects batchSize limit and cleans remaining expired rows across repeated executions", async () => {
    const now = new Date("2026-12-30T02:00:00.000Z");
    const fake = createFakeRateLimitDb([
      { bucketKey: "exp:1", count: 1, windowExpiresAt: new Date("2026-12-30T01:00:00.000Z"), updatedAt: now },
      { bucketKey: "exp:2", count: 1, windowExpiresAt: new Date("2026-12-30T01:10:00.000Z"), updatedAt: now },
      { bucketKey: "exp:3", count: 1, windowExpiresAt: new Date("2026-12-30T01:20:00.000Z"), updatedAt: now },
      { bucketKey: "exp:4", count: 1, windowExpiresAt: new Date("2026-12-30T01:30:00.000Z"), updatedAt: now },
      { bucketKey: "exp:5", count: 1, windowExpiresAt: new Date("2026-12-30T01:40:00.000Z"), updatedAt: now },
      { bucketKey: "active:keep", count: 4, windowExpiresAt: new Date("2026-12-30T02:30:00.000Z"), updatedAt: now },
    ]);

    const run1 = await cleanupExpiredRateLimits({ db: fake.db, now, batchSize: 2 });
    expect(run1).toEqual({ deletedCount: 2, hasMore: true });
    expect(fake.getLastDeleteLimit()).toBe(2);

    const run2 = await cleanupExpiredRateLimits({ db: fake.db, now, batchSize: 2 });
    expect(run2).toEqual({ deletedCount: 2, hasMore: true });

    const run3 = await cleanupExpiredRateLimits({ db: fake.db, now, batchSize: 2 });
    expect(run3).toEqual({ deletedCount: 1, hasMore: false });

    expect(fake.rows.map((r) => r.bucketKey)).toEqual(["active:keep"]);
  });

  it("clamps batchSize to safe bounds", async () => {
    const fake = createFakeRateLimitDb([]);

    await cleanupExpiredRateLimits({ db: fake.db, batchSize: 0 });
    expect(fake.getLastDeleteLimit()).toBe(1);

    await cleanupExpiredRateLimits({ db: fake.db, batchSize: 999999 });
    expect(fake.getLastDeleteLimit()).toBe(MAX_RATE_LIMIT_CLEANUP_BATCH_SIZE);
  });

  it("preserves existing checkRateLimit and enforceRateLimit window behavior", async () => {
    const fake = createFakeRateLimitDb([]);
    const r1 = await checkRateLimit({
      db: fake.db,
      scope: "test_scope",
      identifier: "u:99",
      maxRequests: 2,
      windowMs: 60_000,
    });
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);

    await enforceRateLimit({
      db: fake.db,
      scope: "test_scope",
      identifier: "u:99",
      maxRequests: 2,
      windowMs: 60_000,
    });

    await expect(
      enforceRateLimit({
        db: fake.db,
        scope: "test_scope",
        identifier: "u:99",
        maxRequests: 2,
        windowMs: 60_000,
      }),
    ).rejects.toBeInstanceOf(RateLimitError);
  });
});
