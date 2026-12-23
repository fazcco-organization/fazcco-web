import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import { evaluateCouponRule, type CouponRule } from "./service";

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
