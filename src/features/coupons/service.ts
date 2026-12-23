import { and, eq, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/lib/db";
import { coupons, couponUsage } from "@/lib/db/schema";
import { ValidationError } from "@/lib/errors";

export type CouponRule = {
  id: number;
  code: string;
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
};

export type EvaluatedCoupon = {
  couponId: number;
  code: string;
  discountPaise: number;
  discountType: "percentage" | "fixed";
  discountValue: number;
};

/** Pure coupon validation & discount calculation in integer paise. */
export function evaluateCouponRule(
  coupon: CouponRule,
  subtotalPaise: number,
  opts: { now?: Date; userUsageCount?: number } = {},
): EvaluatedCoupon {
  const now = opts.now ?? new Date();

  if (!coupon.isActive) {
    throw new ValidationError("This coupon code is not active.");
  }
  if (coupon.startsAt && now < coupon.startsAt) {
    throw new ValidationError("This coupon code is not active yet.");
  }
  if (coupon.expiresAt && now > coupon.expiresAt) {
    throw new ValidationError("This coupon code has expired.");
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw new ValidationError("This coupon code has reached its usage limit.");
  }
  if (coupon.perUserLimit !== null && (opts.userUsageCount ?? 0) >= coupon.perUserLimit) {
    throw new ValidationError("You have already used this coupon code the maximum number of times.");
  }
  if (subtotalPaise < coupon.minOrderPaise) {
    throw new ValidationError(`Minimum order amount of ₹${(coupon.minOrderPaise / 100).toLocaleString("en-IN")} is required for this coupon.`);
  }

  let discountPaise = 0;
  if (coupon.discountType === "percentage") {
    const pct = Math.max(0, Math.min(100, coupon.discountValue));
    discountPaise = Math.floor((subtotalPaise * pct) / 100);
    if (coupon.maxDiscountPaise !== null) {
      discountPaise = Math.min(discountPaise, coupon.maxDiscountPaise);
    }
  } else {
    discountPaise = coupon.discountValue;
  }

  discountPaise = Math.max(0, Math.min(subtotalPaise, discountPaise));

  return {
    couponId: coupon.id,
    code: coupon.code,
    discountPaise,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
  };
}

export async function validateCouponForCheckout(
  params: { code: string; subtotalPaise: number; userId?: number | null; guestEmail?: string | null; now?: Date },
  db: DbExecutor = getDb(),
): Promise<EvaluatedCoupon> {
  const normalizedCode = params.code.trim().toUpperCase();
  if (!normalizedCode) {
    throw new ValidationError("Coupon code is required.");
  }

  const rows = await db.select().from(coupons).where(eq(coupons.code, normalizedCode)).limit(1);
  const coupon = rows[0];
  if (!coupon) {
    throw new ValidationError("Invalid coupon code.");
  }

  let userUsageCount = 0;
  if (coupon.perUserLimit !== null) {
    if (params.userId) {
      const countRows = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(couponUsage)
        .where(and(eq(couponUsage.couponId, coupon.id), eq(couponUsage.userId, params.userId)));
      userUsageCount = Number(countRows[0]?.count ?? 0);
    } else if (params.guestEmail) {
      const countRows = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(couponUsage)
        .where(and(eq(couponUsage.couponId, coupon.id), eq(couponUsage.guestEmail, params.guestEmail.trim().toLowerCase())));
      userUsageCount = Number(countRows[0]?.count ?? 0);
    }
  }

  return evaluateCouponRule(coupon, params.subtotalPaise, { now: params.now, userUsageCount });
}

/** Atomically increments coupon.usedCount inside a checkout transaction, preventing limit race conditions. */
export async function claimCouponUsageInTx(
  tx: DbExecutor,
  params: { couponId: number; orderId: number; userId: number | null; guestEmail: string; discountPaise: number },
): Promise<void> {
  const now = new Date();
  const [result] = await tx
    .update(coupons)
    .set({ usedCount: sql`${coupons.usedCount} + 1`, updatedAt: now })
    .where(and(eq(coupons.id, params.couponId), sql`(${coupons.usageLimit} IS NULL OR ${coupons.usedCount} < ${coupons.usageLimit})`));

  if (result.affectedRows !== 1) {
    throw new ValidationError("This coupon code has reached its usage limit.");
  }

  await tx.insert(couponUsage).values({
    couponId: params.couponId,
    orderId: params.orderId,
    userId: params.userId,
    guestEmail: params.guestEmail.trim().toLowerCase(),
    discountPaise: params.discountPaise,
  });
}
