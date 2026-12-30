import { and, eq, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/lib/db";
import { coupons, couponUsage, orders } from "@/lib/db/schema";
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

/**
 * Atomically claims coupon usage inside a checkout transaction:
 * - Locks the coupon row (`FOR UPDATE`) to serialize concurrent claims on the same coupon
 * - Enforces `perUserLimit` (by `userId` or normalized `guestEmail`) inside the transaction
 * - Conditionally increments `usedCount` only while `usedCount < usageLimit`
 * - Inserts the `coupon_usage` row (enforcing 1 usage per order via `uq_coupon_usage_order_id`)
 */
export async function claimCouponUsageInTx(
  tx: DbExecutor,
  params: { couponId: number; orderId: number; userId: number | null; guestEmail: string; discountPaise: number },
): Promise<void> {
  const now = new Date();
  const normalizedEmail = params.guestEmail.trim().toLowerCase();

  const couponQuery = tx.select().from(coupons).where(eq(coupons.id, params.couponId)).limit(1);
  const couponRows = await (typeof (couponQuery as { for?: unknown }).for === "function"
    ? (couponQuery as unknown as { for: (mode: "update") => Promise<(typeof coupons.$inferSelect)[]> }).for("update")
    : couponQuery);
  const coupon = couponRows[0];

  if (!coupon) {
    throw new ValidationError("Invalid coupon code.");
  }

  if (coupon.perUserLimit !== null) {
    const usageCountRows = params.userId
      ? await tx
          .select({ count: sql<number>`COUNT(*)` })
          .from(couponUsage)
          .where(and(eq(couponUsage.couponId, params.couponId), eq(couponUsage.userId, params.userId)))
      : await tx
          .select({ count: sql<number>`COUNT(*)` })
          .from(couponUsage)
          .where(and(eq(couponUsage.couponId, params.couponId), eq(couponUsage.guestEmail, normalizedEmail)));

    const usedByCustomer = Number(usageCountRows[0]?.count ?? 0);
    if (usedByCustomer >= coupon.perUserLimit) {
      throw new ValidationError("You have already used this coupon code the maximum number of times.");
    }
  }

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
    guestEmail: normalizedEmail,
    discountPaise: params.discountPaise,
  });
}

/**
 * Idempotently releases a coupon usage record for an unpaid, cancelled, or expired order
 * inside an active transaction, decrementing `coupons.usedCount` at most once and never below 0.
 * Never releases coupon usage for an order whose `paymentStatus` is `"paid"`.
 */
export async function releaseCouponUsageInTx(
  tx: DbExecutor,
  orderId: number,
  opts: { allowPaid?: boolean } = {},
): Promise<boolean> {
  const orderRows = await tx
    .select({ id: orders.id, paymentStatus: orders.paymentStatus })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  const order = orderRows[0];
  if (order && order.paymentStatus === "paid" && !opts.allowPaid) {
    return false;
  }

  const usageRows = await tx
    .select({ id: couponUsage.id, couponId: couponUsage.couponId })
    .from(couponUsage)
    .where(eq(couponUsage.orderId, orderId))
    .limit(1);
  const usage = usageRows[0];
  if (!usage) {
    return false;
  }

  const [delResult] = await tx
    .delete(couponUsage)
    .where(and(eq(couponUsage.id, usage.id), eq(couponUsage.orderId, orderId)));

  if (delResult.affectedRows !== 1) {
    return false;
  }

  await tx
    .update(coupons)
    .set({
      usedCount: sql`GREATEST(0, CAST(${coupons.usedCount} AS SIGNED) - 1)`,
      updatedAt: new Date(),
    })
    .where(eq(coupons.id, usage.couponId));

  return true;
}
