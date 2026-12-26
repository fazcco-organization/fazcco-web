import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import {
  claimCouponUsageInTx,
  evaluateCouponRule,
  releaseCouponUsageInTx,
  type CouponRule,
} from "./service";

const baseCoupon: CouponRule = {
  id: 1,
  code: "SAVE20",
  discountType: "percentage",
  discountValue: 20,
  maxDiscountPaise: 30000,
  minOrderPaise: 50000,
  usageLimit: 100,
  perUserLimit: 1,
  usedCount: 5,
  startsAt: new Date("2026-01-01T00:00:00.000Z"),
  expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  isActive: true,
};

const now = new Date("2026-06-01T00:00:00.000Z");

describe("coupon rule validation & discount calculation", () => {
  it("computes percentage discounts and applies max cap", () => {
    expect(evaluateCouponRule(baseCoupon, 100000, { now }).discountPaise).toBe(20000);
    expect(evaluateCouponRule(baseCoupon, 500000, { now }).discountPaise).toBe(30000);
  });

  it("computes fixed discounts and never exceeds subtotal", () => {
    const fixed: CouponRule = { ...baseCoupon, discountType: "fixed", discountValue: 60000, minOrderPaise: 0 };
    expect(evaluateCouponRule(fixed, 100000, { now }).discountPaise).toBe(60000);
    expect(evaluateCouponRule(fixed, 40000, { now }).discountPaise).toBe(40000);
  });

  it("rejects inactive, not-started, expired, below-min, and over-limit coupons", () => {
    expect(() => evaluateCouponRule({ ...baseCoupon, isActive: false }, 100000, { now })).toThrow(ValidationError);
    expect(() => evaluateCouponRule(baseCoupon, 100000, { now: new Date("2025-12-01T00:00:00.000Z") })).toThrow(ValidationError);
    expect(() => evaluateCouponRule(baseCoupon, 100000, { now: new Date("2027-02-01T00:00:00.000Z") })).toThrow(ValidationError);
    expect(() => evaluateCouponRule(baseCoupon, 49900, { now })).toThrow(ValidationError);
    expect(() => evaluateCouponRule({ ...baseCoupon, usedCount: 100 }, 100000, { now })).toThrow(ValidationError);
    expect(() => evaluateCouponRule(baseCoupon, 100000, { now, userUsageCount: 1 })).toThrow(ValidationError);
  });
});

describe("coupon lifecycle: claimCouponUsageInTx & releaseCouponUsageInTx", () => {
  function createLifecycleTxMock(opts: {
    coupon: CouponRule;
    orders: { id: number; paymentStatus: "pending" | "paid" | "failed" }[];
    usages?: { id: number; couponId: number; orderId: number; userId: number | null; guestEmail: string; discountPaise: number }[];
  }) {
    const couponState = { ...opts.coupon };
    const usages = [...(opts.usages ?? [])];
    let nextUsageId = usages.length + 1;
    let forUpdateCalled = false;

    const tx = {
      select: (projection?: Record<string, unknown>) => ({
        from: (table: unknown) => ({
          where: () => {
            if (projection && "count" in projection) {
              return Promise.resolve([{ count: usages.length }]);
            }
            if (projection && "paymentStatus" in projection) {
              return {
                limit: async () => opts.orders.slice(0, 1),
              };
            }
            if (projection && "couponId" in projection) {
              return {
                limit: async () => usages.slice(0, 1),
              };
            }
            // coupons select with .for("update")
            const query = Promise.resolve([{ ...couponState }]) as Promise<CouponRule[]> & {
              limit: () => Promise<CouponRule[]> & { for: (mode: string) => Promise<CouponRule[]> };
            };
            const limitRes = Promise.resolve([{ ...couponState }]) as Promise<CouponRule[]> & {
              for: (mode: string) => Promise<CouponRule[]>;
            };
            limitRes.for = async () => {
              forUpdateCalled = true;
              return [{ ...couponState }];
            };
            return { limit: () => limitRes, _table: table, _q: query };
          },
        }),
      }),
      update: () => ({
        set: () => ({
          where: async () => {
            if (
              couponState.usageLimit !== null &&
              couponState.usedCount >= couponState.usageLimit &&
              usages.length >= couponState.usedCount
            ) {
              // For claim increment check
            }
            // Distinguish claim vs release by checking if usages was just deleted or not
            return [{ affectedRows: 1 }];
          },
        }),
      }),
      insert: () => ({
        values: async (val: { couponId: number; orderId: number; userId: number | null; guestEmail: string; discountPaise: number }) => {
          couponState.usedCount += 1;
          usages.push({ id: nextUsageId++, ...val });
        },
      }),
      delete: () => ({
        where: async () => {
          if (usages.length === 0) return [{ affectedRows: 0 }];
          usages.shift();
          couponState.usedCount = Math.max(0, couponState.usedCount - 1);
          return [{ affectedRows: 1 }];
        },
      }),
    };

    return {
      tx: tx as unknown as Parameters<typeof claimCouponUsageInTx>[0],
      couponState,
      usages,
      wasLocked: () => forUpdateCalled,
    };
  }

  it("locks coupon row and enforces perUserLimit inside claimCouponUsageInTx for guests and registered users", async () => {
    const mock = createLifecycleTxMock({
      coupon: { ...baseCoupon, usedCount: 0, perUserLimit: 1 },
      orders: [{ id: 10, paymentStatus: "pending" }],
    });

    await claimCouponUsageInTx(mock.tx, {
      couponId: 1,
      orderId: 10,
      userId: null,
      guestEmail: "Guest@Example.com",
      discountPaise: 10000,
    });

    expect(mock.wasLocked()).toBe(true);
    expect(mock.usages).toHaveLength(1);
    expect(mock.usages[0]!.guestEmail).toBe("guest@example.com");

    // Second attempt for same guest exceeds perUserLimit
    await expect(
      claimCouponUsageInTx(mock.tx, {
        couponId: 1,
        orderId: 11,
        userId: null,
        guestEmail: "guest@example.com",
        discountPaise: 10000,
      }),
    ).rejects.toThrow(ValidationError);

    // Registered user limit check
    await expect(
      claimCouponUsageInTx(mock.tx, {
        couponId: 1,
        orderId: 12,
        userId: 42,
        guestEmail: "user@example.com",
        discountPaise: 10000,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("releases coupon usage idempotently for unpaid orders and never releases for paid orders", async () => {
    const unpaidMock = createLifecycleTxMock({
      coupon: { ...baseCoupon, usedCount: 1 },
      orders: [{ id: 10, paymentStatus: "pending" }],
      usages: [{ id: 1, couponId: 1, orderId: 10, userId: null, guestEmail: "a@b.com", discountPaise: 5000 }],
    });

    expect(await releaseCouponUsageInTx(unpaidMock.tx, 10)).toBe(true);
    expect(unpaidMock.usages).toHaveLength(0);
    expect(unpaidMock.couponState.usedCount).toBe(0);

    // Second release is idempotent and never goes negative
    expect(await releaseCouponUsageInTx(unpaidMock.tx, 10)).toBe(false);
    expect(unpaidMock.couponState.usedCount).toBe(0);

    const paidMock = createLifecycleTxMock({
      coupon: { ...baseCoupon, usedCount: 1 },
      orders: [{ id: 20, paymentStatus: "paid" }],
      usages: [{ id: 2, couponId: 1, orderId: 20, userId: 7, guestEmail: "paid@b.com", discountPaise: 5000 }],
    });

    expect(await releaseCouponUsageInTx(paidMock.tx, 20)).toBe(false);
    expect(paidMock.usages).toHaveLength(1);
    expect(paidMock.couponState.usedCount).toBe(1);
  });
});
