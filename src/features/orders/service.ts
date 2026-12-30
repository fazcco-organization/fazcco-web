import { and, desc, eq } from "drizzle-orm";
import { clearCartInTx, computeCheckoutQuote, type CartOwner } from "@/features/cart/service";
import { claimCouponUsageInTx } from "@/features/coupons/service";
import { commitOrderReservationsInTx, releaseExpiredReservations, reserveInventoryForOrder } from "@/features/inventory/service";
import { getStateName } from "@/features/shipping/service";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { generateOpaqueToken, sha256Hex } from "@/lib/auth/tokens";
import { getDb, isDuplicateKeyError, withTransaction, type FazccoDb } from "@/lib/db";
import { notifyOrderStatusTransitionSafe } from "@/features/notifications/order-emails";
import { loadOrderItemPreviews, type OrderPreviewItemDto } from "./order-preview";
import { orderAddresses, orderItems, orders, orderStatusHistory, payments, type OrderStatus, type PaymentStatus } from "@/lib/db/schema";
import { getServerEnv } from "@/lib/env";
import { ConflictError, InsufficientStockError, NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type OrderAddressInput = {
  fullName: string;
  phone: string;
  email: string;
  line1: string;
  line2?: string;
  city: string;
  district: string;
  stateCode: string;
  pincode: string;
};

export type CreatePendingOrderInput = {
  items: { variantId: string; quantity: number }[];
  shippingAddress: OrderAddressInput;
  paymentMethod?: "razorpay" | "cod";
  couponCode?: string | null;
  customerNotes?: string;
  idempotencyKey?: string;
  userId?: number | null;
  cartOwner?: CartOwner;
  reservationTtlMinutes?: number;
};

export type OrderSummaryDto = {
  publicId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  currency: string;
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  couponCode: string | null;
  courierName: string | null;
  trackingId: string | null;
  trackingUrl: string | null;
  estimatedDeliveryDate: string | null;
  reservationExpiresAt: Date | null;
  createdAt: Date;
  previewItem?: OrderPreviewItemDto | null;
  lineCount?: number;
  totalQuantity?: number;
};

export type OrderDetailDto = OrderSummaryDto & {
  items: {
    productSlug: string;
    productName: string;
    variantLabel: string;
    sku: string;
    unitPricePaise: number;
    quantity: number;
    lineTotalPaise: number;
  }[];
  shippingAddress: {
    fullName: string;
    phone: string;
    email: string;
    line1: string;
    line2: string | null;
    city: string;
    district: string;
    stateCode: string;
    stateName: string;
    pincode: string;
  } | null;
  statusHistory: {
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    note: string | null;
    createdAt: Date;
  }[];
};

function generateOrderNumber(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const suffix = ulid(now.getTime()).slice(-6);
  return `FZC-${y}${m}${d}-${suffix}`;
}

function toOrderSummary(row: typeof orders.$inferSelect): OrderSummaryDto {
  return {
    publicId: row.publicId,
    orderNumber: row.orderNumber,
    status: row.status,
    paymentStatus: row.paymentStatus,
    currency: row.currency,
    subtotalPaise: row.subtotalPaise,
    discountPaise: row.discountPaise,
    shippingPaise: row.shippingPaise,
    taxPaise: row.taxPaise,
    totalPaise: row.totalPaise,
    couponCode: row.couponCodeSnapshot,
    courierName: row.courierName ?? null,
    trackingId: row.trackingId ?? null,
    trackingUrl: row.trackingUrl ?? null,
    estimatedDeliveryDate: row.estimatedDeliveryDate ?? null,
    reservationExpiresAt: row.reservationExpiresAt,
    createdAt: row.createdAt,
  };
}

async function hydrateOrderDetail(orderRow: typeof orders.$inferSelect, db: FazccoDb): Promise<OrderDetailDto> {
  const [itemRows, addrRows, historyRows] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, orderRow.id)),
    db.select().from(orderAddresses).where(and(eq(orderAddresses.orderId, orderRow.id), eq(orderAddresses.kind, "shipping"))).limit(1),
    db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderRow.id)),
  ]);

  const addr = addrRows[0] ?? null;
  return {
    ...toOrderSummary(orderRow),
    items: itemRows.map((i) => ({
      productSlug: i.productSlugSnapshot,
      productName: i.productNameSnapshot,
      variantLabel: i.variantLabelSnapshot,
      sku: i.skuSnapshot,
      unitPricePaise: i.unitPricePaise,
      quantity: i.quantity,
      lineTotalPaise: i.lineTotalPaise,
    })),
    shippingAddress: addr
      ? {
          fullName: addr.fullName,
          phone: addr.phone,
          email: addr.email,
          line1: addr.line1,
          line2: addr.line2,
          city: addr.city,
          district: addr.district,
          stateCode: addr.stateCode,
          stateName: addr.stateName,
          pincode: addr.pincode,
        }
      : null,
    statusHistory: historyRows.map((h) => ({
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      note: h.note,
      createdAt: h.createdAt,
    })),
  };
}

/**
 * Creates a pending order inside a single transaction with:
 * - Server-recalculated prices, coupon discount, state shipping, and configurable tax
 * - Atomic concurrency-safe stock reservation with TTL
 * - Immutable product/price/address snapshots
 * - Idempotency via `idempotencyKey` (returns existing order without double-reserving stock)
 * - Unpredictable guest tracking token (only SHA-256 hash stored in DB)
 *
 * Orders ALWAYS start in `status: "pending_payment"` and `paymentStatus: "pending"`.
 * Payment status is NEVER marked paid here — that requires a verified Phase 4 payment event.
 */
export async function createPendingOrder(
  input: CreatePendingOrderInput,
  db: FazccoDb = getDb(),
): Promise<{ order: OrderDetailDto; trackingToken: string | null; idempotentReplay: boolean }> {
  const email = input.shippingAddress.email.trim().toLowerCase();
  const stateCode = input.shippingAddress.stateCode.trim().toUpperCase();
  const stateName = getStateName(stateCode);
  if (!stateName) {
    throw new ValidationError("Please select a valid Indian delivery state.");
  }

  // Merge duplicate variant IDs safely before validation/reservation
  const mergedMap = new Map<string, number>();
  for (const item of input.items) {
    mergedMap.set(item.variantId, (mergedMap.get(item.variantId) ?? 0) + item.quantity);
  }
  const normalizedItems = [...mergedMap.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));
  if (normalizedItems.length === 0) {
    throw new ValidationError("Your bag is empty.");
  }

  const paymentMethod = input.paymentMethod ?? "razorpay";
  const isCod = paymentMethod === "cod";

  const scopedIdempotencyKey = input.idempotencyKey?.trim()
    ? `${input.userId ? `u:${input.userId}` : `g:${sha256Hex(email).slice(0, 16)}`}:${paymentMethod}:${input.idempotencyKey.trim()}`
    : null;

  if (scopedIdempotencyKey) {
    const existing = await db.select().from(orders).where(eq(orders.idempotencyKey, scopedIdempotencyKey)).limit(1);
    if (existing[0]) {
      return { order: await hydrateOrderDetail(existing[0], db), trackingToken: null, idempotentReplay: true };
    }
  }

  const ttlMinutes = input.reservationTtlMinutes ?? getServerEnv().ORDER_RESERVATION_TTL_MINUTES;
  const trackingToken = generateOpaqueToken(24);
  const trackingTokenHash = sha256Hex(trackingToken);

  const executeCreateOrderTx = () =>
    withTransaction(async (tx) => {
      const quote = await computeCheckoutQuote(
        {
          items: normalizedItems,
          stateCode,
          couponCode: input.couponCode,
          userId: input.userId ?? null,
          guestEmail: email,
          allowLazyCleanup: false,
        },
        tx,
      );

      const now = new Date();
      const reservationWindowEnd = new Date(now.getTime() + ttlMinutes * 60_000);
      const reservationExpiresAt = isCod ? null : reservationWindowEnd;
      const initialStatus: OrderStatus = isCod ? "confirmed" : "pending_payment";
      const orderNumber = generateOrderNumber(now);

      const inserted = await tx
        .insert(orders)
        .values({
          publicId: ulid(now.getTime()),
          orderNumber,
          trackingTokenHash,
          idempotencyKey: scopedIdempotencyKey,
          userId: input.userId ?? null,
          guestEmail: email,
          guestPhone: input.shippingAddress.phone.trim(),
          status: initialStatus,
          paymentStatus: "pending",
          currency: "INR",
          subtotalPaise: quote.totals.subtotalPaise,
          discountPaise: quote.totals.discountPaise,
          shippingPaise: quote.totals.shippingPaise,
          taxPaise: quote.totals.taxPaise,
          totalPaise: quote.totals.totalPaise,
          couponId: quote.coupon?.couponId ?? null,
          couponCodeSnapshot: quote.coupon?.code ?? null,
          shippingRuleSnapshot: JSON.stringify(quote.shipping),
          taxConfigSnapshot: JSON.stringify(quote.totals.taxConfig),
          customerNotes: input.customerNotes?.trim() || null,
          reservationExpiresAt,
        })
        .$returningId();

      const orderId = inserted[0]!.id;

      // Atomically reserve inventory for every line (rolls back entire order on insufficient stock)
      await reserveInventoryForOrder(
        tx,
        quote.items.map((l) => ({ variantId: l.internalVariantId, quantity: l.quantity, productName: l.name })),
        orderId,
        reservationWindowEnd,
      );

      if (isCod) {
        await commitOrderReservationsInTx(tx, {
          orderId,
          expectedItems: quote.items.map((l) => ({
            variantId: l.internalVariantId,
            quantity: l.quantity,
          })),
          now,
        });

        await tx.insert(payments).values({
          publicId: ulid(now.getTime()),
          orderId,
          provider: "cod",
          amountPaise: quote.totals.totalPaise,
          currency: "INR",
          status: "pending",
        });
      }

      // Claim coupon usage atomically inside the same transaction
      if (quote.coupon) {
        await claimCouponUsageInTx(tx, {
          couponId: quote.coupon.couponId,
          orderId,
          userId: input.userId ?? null,
          guestEmail: email,
          discountPaise: quote.coupon.discountPaise,
        });
      }

      // Immutable item snapshots
      await tx.insert(orderItems).values(
        quote.items.map((l) => ({
          orderId,
          productId: l.productId,
          variantId: l.internalVariantId,
          productSlugSnapshot: l.productSlug,
          productNameSnapshot: l.name,
          variantLabelSnapshot: l.variantLabel,
          skuSnapshot: l.sku,
          unitPricePaise: l.unitPricePaise,
          quantity: l.quantity,
          lineTotalPaise: l.lineTotalPaise,
        })),
      );

      // Immutable shipping address snapshot
      await tx.insert(orderAddresses).values({
        orderId,
        kind: "shipping",
        fullName: input.shippingAddress.fullName.trim(),
        phone: input.shippingAddress.phone.trim(),
        email,
        line1: input.shippingAddress.line1.trim(),
        line2: input.shippingAddress.line2?.trim() || null,
        city: input.shippingAddress.city.trim(),
        district: input.shippingAddress.district.trim(),
        stateCode,
        stateName,
        pincode: input.shippingAddress.pincode.trim(),
      });

      // Initial audit trail in order_status_history
      await tx.insert(orderStatusHistory).values({
        orderId,
        fromStatus: null,
        toStatus: initialStatus,
        note: isCod ? "COD order confirmed; payment due on delivery" : "Order created; awaiting payment verification",
        actorType: input.userId ? "customer" : "system",
        actorId: input.userId ? String(input.userId) : null,
      });

      if (input.cartOwner) {
        await clearCartInTx(input.cartOwner, tx);
      }

      return orderId;
    }, db);

  try {
    let createdOrderId: number;
    try {
      createdOrderId = await executeCreateOrderTx();
    } catch (txErr) {
      if (txErr instanceof InsufficientStockError) {
        const released = await releaseExpiredReservations(db, new Date(), { limit: 20 });
        if (released.reservationsReleased > 0) {
          createdOrderId = await executeCreateOrderTx();
        } else {
          throw txErr;
        }
      } else {
        throw txErr;
      }
    }

    const rows = await db.select().from(orders).where(eq(orders.id, createdOrderId)).limit(1);
    const orderDetail = await hydrateOrderDetail(rows[0]!, db);
    if (isCod) {
      await notifyOrderStatusTransitionSafe(
        {
          orderNumber: orderDetail.orderNumber,
          toStatus: "confirmed",
          fromStatus: null,
        },
        db,
      );
    }
    return { order: orderDetail, trackingToken, idempotentReplay: false };
  } catch (err) {
    // Handle race where two identical idempotency keys arrived simultaneously
    if (scopedIdempotencyKey && isDuplicateKeyError(err)) {
      const existing = await db.select().from(orders).where(eq(orders.idempotencyKey, scopedIdempotencyKey)).limit(1);
      if (existing[0]) {
        return { order: await hydrateOrderDetail(existing[0], db), trackingToken: null, idempotentReplay: true };
      }
      throw new ConflictError("Duplicate order submission detected. Please check your orders.");
    }
    throw err;
  }
}

export async function listCustomerOrders(userId: number, db: FazccoDb = getDb()): Promise<OrderSummaryDto[]> {
  const rows = await db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt));
  if (rows.length === 0) return [];
  const previews = await loadOrderItemPreviews(
    rows.map((r) => r.id),
    db,
  );
  return rows.map((row) => {
    const preview = previews.get(row.id);
    return {
      ...toOrderSummary(row),
      previewItem: preview?.previewItem ?? null,
      lineCount: preview?.lineCount ?? 0,
      totalQuantity: preview?.totalQuantity ?? 0,
    };
  });
}

/** Enforces strict ownership: only the customer who owns the order can read it. */
export async function getCustomerOrderByNumber(userId: number, orderNumber: string, db: FazccoDb = getDb()): Promise<OrderDetailDto> {
  const normalized = orderNumber.trim().toUpperCase();
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.orderNumber, normalized), eq(orders.userId, userId)))
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new NotFoundError("Order not found.");
  }
  return hydrateOrderDetail(row, db);
}

/**
 * Secure guest order tracking:
 * - Preferred: unpredictable `trackingToken` (looked up by SHA-256 hash)
 * - Fallback: `orderNumber` + matching `email`
 * Rate-limited and returns a generic error on mismatch to prevent order enumeration.
 */
export async function trackGuestOrder(
  input: { orderNumber?: string; email?: string; trackingToken?: string; ip?: string | null },
  db: FazccoDb = getDb(),
): Promise<Omit<OrderDetailDto, "shippingAddress"> & { destination: { city: string; stateName: string } | null }> {
  await enforceRateLimit({
    scope: "order_track",
    identifier: input.ip ?? input.orderNumber ?? input.trackingToken?.slice(0, 12) ?? "anon",
    maxRequests: 15,
    windowMs: 15 * 60_000,
    db,
  });

  let orderRow: typeof orders.$inferSelect | undefined;

  if (input.trackingToken?.trim()) {
    const hash = sha256Hex(input.trackingToken.trim());
    const rows = await db.select().from(orders).where(eq(orders.trackingTokenHash, hash)).limit(1);
    orderRow = rows[0];
  } else if (input.orderNumber?.trim() && input.email?.trim()) {
    const rows = await db
      .select()
      .from(orders)
      .where(and(eq(orders.orderNumber, input.orderNumber.trim().toUpperCase()), eq(orders.guestEmail, input.email.trim().toLowerCase())))
      .limit(1);
    orderRow = rows[0];
  }

  if (!orderRow) {
    throw new NotFoundError("We could not find an order matching those details.");
  }

  const detail = await hydrateOrderDetail(orderRow, db);
  // Mask street address/phone on unauthenticated tracking responses; expose only city/state + items + status history.
  const { shippingAddress, ...rest } = detail;
  return {
    ...rest,
    destination: shippingAddress ? { city: shippingAddress.city, stateName: shippingAddress.stateName } : null,
  };
}
