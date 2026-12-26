import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";

const mockRecordAdminAuditLogInTx = vi.fn();

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLogInTx: (...args: unknown[]) => mockRecordAdminAuditLogInTx(...args),
}));

import {
  computeCouponStatus,
  createAdminCoupon,
  deleteAdminCoupon,
  patchAdminCoupon,
} from "./admin-service";

type CouponRow = {
  id: number;
  publicId: string;
  code: string;
  description: string | null;
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  usageLimit: number | null;
  perUserLimit: number | null;
  usedCount: number;
  startsAt: Date | null;
  expiresAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type UsageRow = {
  id: number;
  couponId: number;
  orderId: number;
};

function extractStringFromCond(cond: unknown, candidates: string[]): string | null {
  if (!cond || typeof cond !== "object") return null;
  const chunks = (cond as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) return null;
  for (const chunk of chunks) {
    if (chunk && typeof chunk === "object" && "value" in chunk) {
      const val = (chunk as { value: unknown }).value;
      if (typeof val === "string" && candidates.includes(val)) {
        return val;
      }
    }
  }
  return null;
}

function createMockDb(initialCoupons: CouponRow[] = [], initialUsages: UsageRow[] = []) {
  const rows = [...initialCoupons];
  const usages = [...initialUsages];
  let nextId = rows.length + 1;

  const db = {
    transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const tx = {
        select: (projection?: Record<string, unknown>) => ({
          from: () => ({
            where: (cond: unknown) => {
              const allCodes = rows.map((r) => r.code);
              const allPublicIds = rows.map((r) => r.publicId);
              const matchedCode = extractStringFromCond(cond, allCodes);
              const matchedPublicId = extractStringFromCond(cond, allPublicIds);

              if (projection && "count" in projection) {
                return Promise.resolve([{ count: usages.length }]);
              }

              return {
                limit: async () => {
                  if (matchedCode) {
                    return rows.filter((r) => r.code === matchedCode).slice(0, 1).map((r) => ({ ...r }));
                  }
                  if (matchedPublicId) {
                    return rows.filter((r) => r.publicId === matchedPublicId).slice(0, 1).map((r) => ({ ...r }));
                  }
                  // Full-row reload by numeric id (when projection is undefined)
                  if (!projection) {
                    return rows.slice(rows.length - 1).map((r) => ({ ...r }));
                  }
                  return [];
                },
              };
            },
          }),
        }),
        insert: () => ({
          values: async (vals: Omit<CouponRow, "id">) => {
            rows.push({ id: nextId++, ...vals });
          },
        }),
        update: () => ({
          set: (vals: Partial<CouponRow>) => ({
            where: async () => {
              const target = rows[0];
              if (target) Object.assign(target, vals);
            },
          }),
        }),
        delete: () => ({
          where: async () => {
            rows.shift();
          },
        }),
      };
      return fn(tx);
    },
  };

  return { db: db as unknown as Parameters<typeof createAdminCoupon>[2], rows, usages };
}

describe("admin coupons service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates valid percentage and fixed coupons, normalizing code to uppercase and recording audit log", async () => {
    const { db, rows } = createMockDb();

    const pct = await createAdminCoupon(
      {
        code: "  welcome10 ",
        description: "10% off",
        discountType: "percentage",
        discountValue: 10,
        maxDiscountPaise: 50000,
        minOrderPaise: 100000,
        usageLimit: 100,
        perUserLimit: 1,
        isActive: true,
      },
      { adminPublicId: "01ADMIN", ip: "127.0.0.1" },
      db,
    );

    expect(pct.code).toBe("WELCOME10");
    expect(pct.discountType).toBe("percentage");
    expect(pct.discountValue).toBe(10);
    expect(pct.maxDiscountPaise).toBe(50000);
    expect(pct.usedCount).toBe(0);
    expect(rows).toHaveLength(1);
    expect(mockRecordAdminAuditLogInTx).toHaveBeenCalledTimes(1);

    const fixed = await createAdminCoupon(
      {
        code: "FLAT250",
        discountType: "fixed",
        discountValue: 25000,
        maxDiscountPaise: 9999, // ignored for fixed
      },
      { adminPublicId: "01ADMIN" },
      db,
    );
    expect(fixed.code).toBe("FLAT250");
    expect(fixed.maxDiscountPaise).toBeNull();
  });

  it("rejects invalid discount values, date ranges, and duplicate codes", async () => {
    const { db } = createMockDb([
      {
        id: 1,
        publicId: "01EXIST0000000000000000001",
        code: "SAVE20",
        description: null,
        discountType: "percentage",
        discountValue: 20,
        maxDiscountPaise: null,
        minOrderPaise: 0,
        usageLimit: null,
        perUserLimit: null,
        usedCount: 0,
        startsAt: null,
        expiresAt: null,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    await expect(
      createAdminCoupon(
        { code: "SAVE20", discountType: "percentage", discountValue: 15 },
        { adminPublicId: "01ADMIN" },
        db,
      ),
    ).rejects.toThrow(ConflictError);

    await expect(
      createAdminCoupon(
        { code: "BADPCT", discountType: "percentage", discountValue: 101 },
        { adminPublicId: "01ADMIN" },
        db,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      createAdminCoupon(
        { code: "BADFIX", discountType: "fixed", discountValue: 0 },
        { adminPublicId: "01ADMIN" },
        db,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      createAdminCoupon(
        {
          code: "BADDATES",
          discountType: "percentage",
          discountValue: 10,
          startsAt: "2026-06-10T00:00:00.000Z",
          expiresAt: "2026-06-01T00:00:00.000Z",
        },
        { adminPublicId: "01ADMIN" },
        db,
      ),
    ).rejects.toThrow(ValidationError);
  });

  it("updates and toggles active status without resetting usedCount", async () => {
    const { db, rows } = createMockDb([
      {
        id: 1,
        publicId: "01COUPON000000000000000001",
        code: "LAUNCH15",
        description: "Launch",
        discountType: "percentage",
        discountValue: 15,
        maxDiscountPaise: null,
        minOrderPaise: 0,
        usageLimit: 50,
        perUserLimit: 1,
        usedCount: 12,
        startsAt: null,
        expiresAt: null,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const updated = await patchAdminCoupon(
      "01COUPON000000000000000001",
      { isActive: false, discountValue: 10 },
      { adminPublicId: "01ADMIN" },
      db,
    );

    expect(updated.isActive).toBe(false);
    expect(updated.discountValue).toBe(10);
    expect(updated.usedCount).toBe(12);
    expect(rows[0]!.usedCount).toBe(12);
  });

  it("prevents deletion of used coupons and allows deletion of unused coupons", async () => {
    const usedDb = createMockDb([
      {
        id: 1,
        publicId: "01USED00000000000000000001",
        code: "USED10",
        description: null,
        discountType: "percentage",
        discountValue: 10,
        maxDiscountPaise: null,
        minOrderPaise: 0,
        usageLimit: null,
        perUserLimit: null,
        usedCount: 3,
        startsAt: null,
        expiresAt: null,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    await expect(
      deleteAdminCoupon("01USED00000000000000000001", { adminPublicId: "01ADMIN" }, usedDb.db),
    ).rejects.toThrow(ConflictError);

    const unusedDb = createMockDb([
      {
        id: 1,
        publicId: "01UNUSED000000000000000001",
        code: "UNUSED10",
        description: null,
        discountType: "percentage",
        discountValue: 10,
        maxDiscountPaise: null,
        minOrderPaise: 0,
        usageLimit: null,
        perUserLimit: null,
        usedCount: 0,
        startsAt: null,
        expiresAt: null,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const res = await deleteAdminCoupon("01UNUSED000000000000000001", { adminPublicId: "01ADMIN" }, unusedDb.db);
    expect(res.deleted).toBe(true);
    expect(unusedDb.rows).toHaveLength(0);

    await expect(
      deleteAdminCoupon("01MISSING00000000000000001", { adminPublicId: "01ADMIN" }, unusedDb.db),
    ).rejects.toThrow(NotFoundError);
  });

  it("computes status accurately for active, inactive, scheduled, and expired coupons", () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    expect(computeCouponStatus({ isActive: true, startsAt: null, expiresAt: null }, now)).toBe("active");
    expect(computeCouponStatus({ isActive: false, startsAt: null, expiresAt: null }, now)).toBe("inactive");
    expect(
      computeCouponStatus({ isActive: true, startsAt: new Date("2026-07-01T00:00:00.000Z"), expiresAt: null }, now),
    ).toBe("scheduled");
    expect(
      computeCouponStatus({ isActive: true, startsAt: null, expiresAt: new Date("2026-05-01T00:00:00.000Z") }, now),
    ).toBe("expired");
  });
});
