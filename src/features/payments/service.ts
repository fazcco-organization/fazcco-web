import "server-only";
import { and, asc, desc, eq, inArray, lt, lte, notInArray, or, sql } from "drizzle-orm";
import { releaseCouponUsageInTx } from "@/features/coupons/service";
import { commitOrderReservationsInTx, releaseOrderReservationsInTx, restockCommittedOrderReservationsInTx } from "@/features/inventory/service";
import { notifyOrderStatusTransitionSafe } from "@/features/notifications/order-emails";
import { sha256Hex } from "@/lib/auth/tokens";
import { getDb, isDuplicateKeyError, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import {
  auditLogs,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  paymentEvents,
  paymentRefunds,
  payments,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/db/schema";
import { getServerEnv } from "@/lib/env";
import { AppError, AuthenticationError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  createRazorpayOrder,
  fetchRazorpayOrderPayments,
  fetchRazorpayOrdersByReceipt,
  fetchRazorpayPayment,
  fetchRazorpayPaymentRefunds,
  fetchRazorpayRefund,
  RazorpayOrderRejectedError,
  RazorpayUncertainError,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
  type RazorpayRefundResponse,
} from "@/lib/razorpay";
import { ulid } from "@/lib/ulid";

async function loadAuthorizedOrder(
  input: { orderNumber: string; trackingToken?: string | null; userId?: number | null },
  db: DbExecutor,
): Promise<typeof orders.$inferSelect> {
  const normalized = input.orderNumber.trim().toUpperCase();
  const rows = await db.select().from(orders).where(eq(orders.orderNumber, normalized)).limit(1);
  const order = rows[0];
  if (!order) {
    throw new NotFoundError("Order not found.");
  }

  const ownsByUser = Boolean(input.userId && order.userId === input.userId);
  const ownsByToken = Boolean(
    input.trackingToken?.trim() && sha256Hex(input.trackingToken.trim()) === order.trackingTokenHash,
  );

  if (!ownsByUser && !ownsByToken) {
    throw new AuthenticationError("You are not authorized to access this order.");
  }

  return order;
}

export type RazorpayCheckoutOrderDto = {
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  orderNumber: string;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
};

const ORDER_CLAIM_LEASE_MS = 30_000;

function selectBestRecoverableRazorpayOrder<
  T extends { id: string; receipt: string | null; amount: number; currency: string; status: string; created_at?: number },
>(items: T[], expected: { orderNumber: string; amountPaise: number; currency: string }): T | undefined {
  const candidates = items.filter(
    (o) =>
      o.receipt === expected.orderNumber &&
      o.amount === expected.amountPaise &&
      o.currency === expected.currency &&
      o.status !== "paid",
  );
  if (candidates.length === 0) return undefined;

  return candidates.sort((a, b) => {
    const aCreatedScore = a.status === "created" ? 1 : 0;
    const bCreatedScore = b.status === "created" ? 1 : 0;
    if (aCreatedScore !== bCreatedScore) return bCreatedScore - aCreatedScore;

    const aTime = a.created_at ?? 0;
    const bTime = b.created_at ?? 0;
    if (aTime !== bTime) return bTime - aTime;

    return b.id.localeCompare(a.id);
  })[0];
}

/**
 * Creates (or reuses an active) server-side Razorpay order for a pending application order.
 * Amount and currency are ALWAYS read from the server-persisted `orders` row.
 *
 * Uses a short `SELECT ... FOR UPDATE` transaction on `orders` to claim/reuse a `payments`
 * row with a unique per-attempt fencing token (`publicId` + `failureReason` attempt token)
 * before calling Razorpay over the network.
 */
export async function createRazorpayOrderForAppOrder(
  input: { orderNumber: string; trackingToken?: string | null; userId?: number | null },
  db: FazccoDb = getDb(),
): Promise<RazorpayCheckoutOrderDto> {
  const env = getServerEnv();
  const publicKeyId = env.NEXT_PUBLIC_RAZORPAY_KEY_ID || env.RAZORPAY_KEY_ID;
  if (!publicKeyId || !env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new ValidationError("Online payment is not configured yet.");
  }

  const normalizedOrderNumber = input.orderNumber.trim().toUpperCase();
  const now = new Date();

  type ClaimPlan =
    | {
        action: "reuse";
        razorpayOrderId: string;
        orderNumber: string;
        amountPaise: number;
        currency: string;
        prefill: { name: string; email: string; contact: string };
      }
    | {
        action: "create" | "recover_only";
        claimPublicId: string;
        attemptToken: string;
        orderPublicId: string;
        orderNumber: string;
        amountPaise: number;
        currency: string;
        prefill: { name: string; email: string; contact: string };
      };

  const plan = await withTransaction<ClaimPlan>(async (tx) => {
    const orderQuery = tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, normalizedOrderNumber))
      .limit(1);
    const orderRows = await (typeof orderQuery.for === "function" ? orderQuery.for("update") : orderQuery);
    const order = orderRows[0];
    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    const ownsByUser = Boolean(input.userId && order.userId === input.userId);
    const ownsByToken = Boolean(
      input.trackingToken?.trim() && sha256Hex(input.trackingToken.trim()) === order.trackingTokenHash,
    );
    if (!ownsByUser && !ownsByToken) {
      throw new AuthenticationError("You are not authorized to access this order.");
    }

    if (order.paymentStatus === "paid") {
      throw new ConflictError("This order has already been paid.");
    }
    if (order.status !== "pending_payment") {
      throw new ConflictError(`Order cannot be paid in status "${order.status}".`);
    }
    if (order.reservationExpiresAt && order.reservationExpiresAt.getTime() <= now.getTime()) {
      throw new ConflictError("Your order reservation has expired. Please place a new order.");
    }

    const [existingPayments, addrRows] = await Promise.all([
      tx
        .select()
        .from(payments)
        .where(and(eq(payments.orderId, order.id), eq(payments.provider, "razorpay")))
        .orderBy(desc(payments.id))
        .limit(1),
      tx
        .select()
        .from(orderAddresses)
        .where(and(eq(orderAddresses.orderId, order.id), eq(orderAddresses.kind, "shipping")))
        .limit(1),
    ]);

    const addr = addrRows[0];
    const prefill = {
      name: addr?.fullName ?? "",
      email: order.guestEmail,
      contact: order.guestPhone,
    };

    const existing = existingPayments[0];
    if (
      existing &&
      existing.providerOrderId &&
      (existing.status === "created" || existing.status === "pending") &&
      existing.amountPaise === order.totalPaise &&
      existing.currency === order.currency
    ) {
      return {
        action: "reuse",
        razorpayOrderId: existing.providerOrderId,
        orderNumber: order.orderNumber,
        amountPaise: order.totalPaise,
        currency: order.currency,
        prefill,
      };
    }

    if (existing && !existing.providerOrderId && existing.status === "pending") {
      const isFreshActiveClaim =
        existing.failureReason !== "uncertain_provider_outcome" &&
        existing.updatedAt.getTime() > now.getTime() - ORDER_CLAIM_LEASE_MS;

      if (isFreshActiveClaim) {
        throw new ConflictError("Payment initialization is already in progress. Please try again in a moment.");
      }

      // Fence off the stale/uncertain claim so a delayed original worker cannot mutate it or the new claim.
      await tx
        .update(payments)
        .set({
          status: "failed",
          failureReason: "stale_claim_superseded",
          updatedAt: now,
        })
        .where(and(eq(payments.publicId, existing.publicId), eq(payments.status, "pending")));

      const recoveryClaimPublicId = ulid();
      const attemptToken = `recover:${ulid()}`;
      await tx.insert(payments).values({
        publicId: recoveryClaimPublicId,
        orderId: order.id,
        provider: "razorpay",
        providerOrderId: null,
        amountPaise: order.totalPaise,
        currency: order.currency,
        status: "pending",
        failureReason: attemptToken,
        createdAt: now,
        updatedAt: now,
      });

      return {
        action: "recover_only",
        claimPublicId: recoveryClaimPublicId,
        attemptToken,
        orderPublicId: order.publicId,
        orderNumber: order.orderNumber,
        amountPaise: order.totalPaise,
        currency: order.currency,
        prefill,
      };
    }

    const claimPublicId = ulid();
    const attemptToken = `attempt:${ulid()}`;
    await tx.insert(payments).values({
      publicId: claimPublicId,
      orderId: order.id,
      provider: "razorpay",
      providerOrderId: null,
      amountPaise: order.totalPaise,
      currency: order.currency,
      status: "pending",
      failureReason: attemptToken,
      createdAt: now,
      updatedAt: now,
    });

    return {
      action: "create",
      claimPublicId,
      attemptToken,
      orderPublicId: order.publicId,
      orderNumber: order.orderNumber,
      amountPaise: order.totalPaise,
      currency: order.currency,
      prefill,
    };
  }, db);

  if (plan.action === "reuse") {
    return {
      keyId: publicKeyId,
      razorpayOrderId: plan.razorpayOrderId,
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      orderNumber: plan.orderNumber,
      prefill: plan.prefill,
    };
  }

  const claimOwnershipWhere = and(
    eq(payments.publicId, plan.claimPublicId),
    eq(payments.status, "pending"),
    eq(payments.failureReason, plan.attemptToken),
  );

  let resolvedRazorpayOrderId: string | null = null;

  try {
    if (plan.action === "recover_only") {
      const existingProviderOrders = await fetchRazorpayOrdersByReceipt(plan.orderNumber);
      const matched = selectBestRecoverableRazorpayOrder(existingProviderOrders, {
        orderNumber: plan.orderNumber,
        amountPaise: plan.amountPaise,
        currency: plan.currency,
      });

      if (!matched) {
        // Never blindly create another Razorpay order after an uncertain/stale outcome.
        throw new RazorpayUncertainError(
          "Payment initialization outcome is still uncertain; please retry shortly.",
        );
      }
      resolvedRazorpayOrderId = matched.id;
    } else {
      const rzpOrder = await createRazorpayOrder({
        amountPaise: plan.amountPaise,
        currency: plan.currency,
        receipt: plan.orderNumber,
        notes: { orderNumber: plan.orderNumber, orderPublicId: plan.orderPublicId },
      });
      resolvedRazorpayOrderId = rzpOrder.id;
    }

    const [upd] = await db
      .update(payments)
      .set({
        providerOrderId: resolvedRazorpayOrderId,
        status: "created",
        failureReason: null,
        updatedAt: new Date(),
      })
      .where(claimOwnershipWhere);

    if ((upd?.affectedRows ?? 0) !== 1) {
      throw new ConflictError("Payment initialization was superseded by a newer attempt. Please retry.");
    }

    return {
      keyId: publicKeyId,
      razorpayOrderId: resolvedRazorpayOrderId,
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      orderNumber: plan.orderNumber,
      prefill: plan.prefill,
    };
  } catch (err) {
    if (err instanceof ConflictError) {
      throw err;
    }

    if (err instanceof RazorpayOrderRejectedError) {
      await db
        .update(payments)
        .set({
          status: "failed",
          failureReason: "provider_rejected",
          updatedAt: new Date(),
        })
        .where(claimOwnershipWhere);
      throw err;
    }

    await db
      .update(payments)
      .set({
        failureReason: "uncertain_provider_outcome",
        updatedAt: new Date(),
      })
      .where(claimOwnershipWhere);

    if (err instanceof AppError) {
      throw err;
    }
    throw new RazorpayUncertainError("Razorpay order initialization outcome is uncertain; please retry.");
  }
}

const WEBHOOK_LEASE_MS = 5 * 60_000;
const REFUND_LEASE_MS = 2 * 60_000;
const MAX_WEBHOOK_RETRY_ATTEMPTS = 5;

function sanitizePaymentError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : "Payment processing error";
  return raw
    .replace(/rzp_(?:test|live)_[A-Za-z0-9]+/gi, "[REDACTED_KEY]")
    .replace(/whsec_[A-Za-z0-9]+/gi, "[REDACTED_SECRET]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .slice(0, 250);
}

type PaymentMismatchCategory =
  | "missing_payment_id"
  | "provider_order_id_mismatch"
  | "internal_order_mismatch"
  | "amount_mismatch"
  | "currency_mismatch"
  | "conflicting_captured_payment"
  | "refund_payment_id_mismatch";

function sanitizeShortToken(val: string | undefined | null, maxLen = 128): string | null {
  if (!val) return null;
  const cleaned = val
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/rzp_(?:test|live)_[A-Za-z0-9]+/gi, "[REDACTED_KEY]")
    .replace(/whsec_[A-Za-z0-9]+/gi, "[REDACTED_SECRET]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  return cleaned ? cleaned.slice(0, maxLen) : null;
}

async function recordPaymentMismatchAudit(
  input: {
    source: "verify" | "webhook";
    order: typeof orders.$inferSelect;
    payment: typeof payments.$inferSelect;
    mismatchCategory: PaymentMismatchCategory;
    providerPaymentId?: string;
    observedProviderOrderId?: string;
    observedAmountPaise?: number;
    observedCurrency?: string;
    actorId: string | null;
    webhookEventType?: string;
  },
  db: FazccoDb,
): Promise<void> {
  const metadata: Record<string, unknown> = {
    source: input.source,
    mismatchCategory: input.mismatchCategory,
    internalOrderId: input.order.id,
    orderNumber: input.order.orderNumber,
    providerPaymentId: sanitizeShortToken(input.providerPaymentId, 128),
    observedProviderOrderId: sanitizeShortToken(input.observedProviderOrderId, 128),
    expectedProviderOrderId: input.payment.providerOrderId,
    observedAmountPaise:
      typeof input.observedAmountPaise === "number" && Number.isFinite(input.observedAmountPaise)
        ? input.observedAmountPaise
        : null,
    expectedAmountPaise: input.order.totalPaise,
    observedCurrency: sanitizeShortToken(input.observedCurrency, 12),
    expectedCurrency: input.order.currency,
  };
  if (input.webhookEventType) {
    metadata.webhookEventType = sanitizeShortToken(input.webhookEventType, 64);
  }

  await db.insert(auditLogs).values({
    actorType: "system",
    actorId: sanitizeShortToken(input.actorId, 64),
    action: "payment.mismatch_detected",
    entityType: "order",
    entityId: input.order.publicId,
    metadataJson: JSON.stringify(metadata),
    ipHash: null,
  });
}

function validatePaymentMatch(input: {
  order: typeof orders.$inferSelect;
  payment: typeof payments.$inferSelect;
  providerPaymentId: string | undefined;
  providerOrderId: string | undefined;
  amount: number | undefined;
  currency: string | undefined;
}): { category: PaymentMismatchCategory; message: string } | null {
  if (!input.providerPaymentId?.trim()) {
    return { category: "missing_payment_id", message: "Missing Razorpay payment ID." };
  }
  if (!input.providerOrderId?.trim() || input.providerOrderId.trim() !== input.payment.providerOrderId) {
    return {
      category: "provider_order_id_mismatch",
      message: "Razorpay order ID does not match the stored payment order.",
    };
  }
  if (input.payment.orderId !== input.order.id) {
    return {
      category: "internal_order_mismatch",
      message: "Payment does not belong to the expected internal order.",
    };
  }
  if (typeof input.amount !== "number" || input.amount !== input.order.totalPaise) {
    return { category: "amount_mismatch", message: "Payment amount does not match the order total." };
  }
  if (!input.currency || input.currency.toUpperCase() !== input.order.currency.toUpperCase()) {
    return { category: "currency_mismatch", message: "Payment currency does not match the order currency." };
  }
  if (
    input.payment.providerPaymentId &&
    input.payment.providerPaymentId !== input.providerPaymentId.trim() &&
    (input.payment.status === "captured" || input.payment.status === "refunded")
  ) {
    return {
      category: "conflicting_captured_payment",
      message: "Order has already been paid with a different payment.",
    };
  }
  return null;
}

async function recordAuthorizedPaymentInTx(
  input: {
    orderId: number;
    paymentId: number;
    providerPaymentId: string;
  },
  db: FazccoDb,
): Promise<{ orderNumber: string; status: OrderStatus; paymentStatus: PaymentStatus; alreadyProcessed: boolean }> {
  return withTransaction(async (tx) => {
    const orderRows = await tx.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
    const order = orderRows[0]!;
    const paymentRows = await tx.select().from(payments).where(eq(payments.id, input.paymentId)).limit(1);
    const payment = paymentRows[0]!;

    // Never downgrade captured/paid/refunded states on out-of-order authorized events
    if (
      payment.status === "captured" ||
      payment.status === "refunded" ||
      order.paymentStatus === "paid" ||
      order.paymentStatus === "refunded"
    ) {
      return {
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        alreadyProcessed: true,
      };
    }

    const now = new Date();
    if (payment.status === "created" || payment.status === "pending") {
      await tx
        .update(payments)
        .set({
          providerPaymentId: input.providerPaymentId,
          status: "authorized",
          updatedAt: now,
        })
        .where(and(eq(payments.id, payment.id), inArray(payments.status, ["created", "pending"])));
    }

    if (order.paymentStatus === "pending") {
      await tx
        .update(orders)
        .set({
          paymentStatus: "authorized",
          updatedAt: now,
        })
        .where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "pending")));
    }

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus === "pending" ? ("authorized" as PaymentStatus) : order.paymentStatus,
      alreadyProcessed: payment.status === "authorized",
    };
  }, db);
}

/**
 * Two-phase durable payment capture:
 * - Tx 1: Persist verified capture (`payments.status = 'captured'`, `orders.paymentStatus = 'paid'`).
 *   Never rolled back by expired/released inventory reservations.
 * - Tx 2: Commit unexpired reservations (`confirmed`), or escalate expired/cancelled orders to `payment_review`.
 */
async function recordCapturedPaymentAndFinalizeOrder(
  input: {
    orderId: number;
    paymentId: number;
    providerPaymentId: string;
    actorType: "system" | "webhook";
    actorId: string | null;
    notePrefix: string;
  },
  db: FazccoDb,
): Promise<{ orderNumber: string; status: OrderStatus; paymentStatus: PaymentStatus; alreadyProcessed: boolean }> {
  const now = new Date();

  // Tx 1: Durable payment capture (independent of inventory commitment)
  const capturedState = await withTransaction(async (tx) => {
    const orderRows = await tx.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
    const order = orderRows[0]!;
    const paymentRows = await tx.select().from(payments).where(eq(payments.id, input.paymentId)).limit(1);
    const payment = paymentRows[0]!;

    if (
      payment.status === "captured" &&
      payment.providerPaymentId &&
      payment.providerPaymentId !== input.providerPaymentId
    ) {
      throw new ConflictError("Order has already been paid with a different payment.");
    }

    if (payment.status !== "captured" && payment.status !== "refunded") {
      await tx
        .update(payments)
        .set({
          providerPaymentId: input.providerPaymentId,
          status: "captured",
          capturedAt: payment.capturedAt ?? now,
          failureReason: null,
          updatedAt: now,
        })
        .where(and(eq(payments.id, payment.id), notInArray(payments.status, ["captured", "refunded"])));
    }

    if (order.paymentStatus !== "paid" && order.paymentStatus !== "refunded") {
      await tx
        .update(orders)
        .set({
          paymentStatus: "paid",
          updatedAt: now,
        })
        .where(and(eq(orders.id, order.id), notInArray(orders.paymentStatus, ["paid", "refunded"])));
    }

    return { orderNumber: order.orderNumber, currentStatus: order.status, currentPaymentStatus: order.paymentStatus };
  }, db);

  // Tx 2: Inventory commitment or late-payment escalation to `payment_review`
  const result = await withTransaction(async (tx) => {
    const orderRows = await tx.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
    const order = orderRows[0]!;

    if (
      order.status === "confirmed" ||
      order.status === "processing" ||
      order.status === "packed" ||
      order.status === "shipped" ||
      order.status === "out_for_delivery" ||
      order.status === "delivered" ||
      order.status === "refunded" ||
      order.status === "payment_review"
    ) {
      return {
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        alreadyProcessed: capturedState.currentPaymentStatus === "paid",
      };
    }

    if (order.status === "pending_payment") {
      const items = await tx
        .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));

      try {
        await commitOrderReservationsInTx(tx, {
          orderId: order.id,
          expectedItems: items,
          actorAdminId: null,
          now,
        });

        const [ordUpd] = await tx
          .update(orders)
          .set({ status: "confirmed", paymentStatus: "paid", updatedAt: now })
          .where(and(eq(orders.id, order.id), eq(orders.status, "pending_payment")));

        if (ordUpd.affectedRows !== 1) {
          throw new ConflictError("Order status changed concurrently.");
        }

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromStatus: "pending_payment",
          toStatus: "confirmed",
          note: `${input.notePrefix} (${input.providerPaymentId})`,
          actorType: input.actorType,
          actorId: input.actorId,
        });

        return {
          orderNumber: order.orderNumber,
          status: "confirmed" as OrderStatus,
          paymentStatus: "paid" as PaymentStatus,
          alreadyProcessed: false,
        };
      } catch (err) {
        if (!(err instanceof ConflictError)) throw err;

        // Reservation expired or missing: release any remaining active expired reservations
        // and escalate order to `payment_review` while keeping captured payment intact.
        await releaseOrderReservationsInTx(
          tx,
          order.id,
          "expired",
          "Reservation expired before capture; moved to payment review",
        );

        const [revUpd] = await tx
          .update(orders)
          .set({ status: "payment_review", paymentStatus: "paid", updatedAt: now })
          .where(and(eq(orders.id, order.id), eq(orders.status, "pending_payment")));

        if (revUpd.affectedRows !== 1) {
          throw new ConflictError("Order status changed concurrently.");
        }

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromStatus: "pending_payment",
          toStatus: "payment_review",
          note: `Payment captured after reservation expiry (${input.providerPaymentId}); awaiting admin recovery or refund`,
          actorType: input.actorType,
          actorId: input.actorId,
        });

        return {
          orderNumber: order.orderNumber,
          status: "payment_review" as OrderStatus,
          paymentStatus: "paid" as PaymentStatus,
          alreadyProcessed: false,
        };
      }
    }

    // Order was already cancelled (e.g., by reservation cleanup): escalate to `payment_review`
    const [revUpd] = await tx
      .update(orders)
      .set({ status: "payment_review", paymentStatus: "paid", updatedAt: now })
      .where(and(eq(orders.id, order.id), eq(orders.status, "cancelled")));

    if (revUpd.affectedRows !== 1) {
      throw new ConflictError(`Order cannot be finalized from status "${order.status}".`);
    }

    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromStatus: "cancelled",
      toStatus: "payment_review",
      note: `Late payment captured after order cancellation (${input.providerPaymentId}); awaiting admin recovery or refund`,
      actorType: input.actorType,
      actorId: input.actorId,
    });

    return {
      orderNumber: order.orderNumber,
      status: "payment_review" as OrderStatus,
      paymentStatus: "paid" as PaymentStatus,
      alreadyProcessed: false,
    };
  }, db);

  if (result.status === "confirmed" && !result.alreadyProcessed) {
    await notifyOrderStatusTransitionSafe(
      {
        orderNumber: result.orderNumber,
        toStatus: "confirmed",
        fromStatus: "pending_payment",
      },
      db,
    );
  }

  return result;
}

/**
 * Verifies Razorpay Checkout signature + fetches authoritative payment status from Razorpay API,
 * then durably records captured payments (even if inventory reservation expired -> `payment_review`)
 * or records authorized-only payments without confirming the order.
 */
export async function verifyRazorpayPaymentForOrder(
  input: {
    orderNumber: string;
    trackingToken?: string | null;
    userId?: number | null;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  },
  db: FazccoDb = getDb(),
): Promise<{ orderNumber: string; status: OrderStatus; paymentStatus: PaymentStatus; alreadyProcessed: boolean }> {
  const authorizedOrder = await loadAuthorizedOrder(input, db);

  const validSig = verifyRazorpayCheckoutSignature({
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpaySignature: input.razorpaySignature,
  });
  if (!validSig) {
    throw new AuthenticationError("Invalid Razorpay payment signature.");
  }

  // Server-to-server verification: never trust client-supplied success without checking Razorpay API
  const rzpPayment = await fetchRazorpayPayment(input.razorpayPaymentId);

  const paymentRows = await db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, authorizedOrder.id), eq(payments.providerOrderId, input.razorpayOrderId)))
    .limit(1);
  const payment = paymentRows[0];
  if (!payment) {
    throw new NotFoundError("Payment record for this Razorpay order was not found.");
  }

  const mismatch = validatePaymentMatch({
    order: authorizedOrder,
    payment,
    providerPaymentId: rzpPayment.id,
    providerOrderId: rzpPayment.order_id ?? undefined,
    amount: rzpPayment.amount,
    currency: rzpPayment.currency,
  });
  if (mismatch) {
    await recordPaymentMismatchAudit(
      {
        source: "verify",
        order: authorizedOrder,
        payment,
        mismatchCategory: mismatch.category,
        providerPaymentId: rzpPayment.id,
        observedProviderOrderId: rzpPayment.order_id ?? undefined,
        observedAmountPaise: rzpPayment.amount,
        observedCurrency: rzpPayment.currency,
        actorId: null,
      },
      db,
    );
    throw new ConflictError(mismatch.message);
  }

  if (rzpPayment.status === "authorized") {
    return recordAuthorizedPaymentInTx(
      {
        orderId: authorizedOrder.id,
        paymentId: payment.id,
        providerPaymentId: rzpPayment.id,
      },
      db,
    );
  }

  if (rzpPayment.status !== "captured") {
    throw new ConflictError(`Payment is not captured (status: ${rzpPayment.status}).`);
  }

  return recordCapturedPaymentAndFinalizeOrder(
    {
      orderId: authorizedOrder.id,
      paymentId: payment.id,
      providerPaymentId: rzpPayment.id,
      actorType: "system",
      actorId: null,
      notePrefix: "Payment verified via Razorpay",
    },
    db,
  );
}

type RazorpayWebhookPayload = {
  event?: string;
  id?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        error_description?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        notes?: Record<string, string>;
      };
    };
  };
};

/**
 * Applies a verified Razorpay refund outcome (`processed`, `failed`, or `pending`) atomically.
 * Only a verified `processed` full refund marks `payments.status = 'refunded'` and `orders.paymentStatus = 'refunded'`.
 */
export async function applyVerifiedRefundOutcome(
  input: {
    refundRowId: number;
    providerRefund: RazorpayRefundResponse;
    actorType: "admin" | "webhook" | "system";
    actorId: string | null;
  },
  db: FazccoDb = getDb(),
): Promise<"processed" | "failed" | "pending"> {
  const now = new Date();
  const rzpStatus = input.providerRefund.status;

  if (rzpStatus === "processed") {
    await withTransaction(async (tx) => {
      const refRows = await tx.select().from(paymentRefunds).where(eq(paymentRefunds.id, input.refundRowId)).limit(1);
      const ref = refRows[0];
      if (!ref || ref.status === "processed") return;

      if (input.providerRefund.amount !== ref.amountPaise || input.providerRefund.currency !== ref.currency) {
        throw new ConflictError("Razorpay refund amount or currency does not match expected full refund.");
      }

      await tx
        .update(paymentRefunds)
        .set({
          providerRefundId: input.providerRefund.id,
          status: "processed",
          failureReason: null,
          lockedAt: null,
          lastReconciledAt: now,
          updatedAt: now,
        })
        .where(and(eq(paymentRefunds.id, ref.id), notInArray(paymentRefunds.status, ["processed"])));

      await tx
        .update(payments)
        .set({ status: "refunded", updatedAt: now })
        .where(and(eq(payments.id, ref.paymentId), eq(payments.status, "captured")));

      const orderQuery = tx.select().from(orders).where(eq(orders.id, ref.orderId)).limit(1);
      const orderRows = await (typeof orderQuery.for === "function" ? orderQuery.for("update") : orderQuery);
      const order = orderRows[0];
      if (!order) return;

      if (order.status === "pending_payment" || order.status === "payment_review") {
        await releaseOrderReservationsInTx(tx, order.id, "released", "Order refunded");
        await releaseCouponUsageInTx(tx, order.id, { allowPaid: true });
      } else if (["confirmed", "processing", "packed", "cancelled"].includes(order.status)) {
        await restockCommittedOrderReservationsInTx(
          tx,
          order.id,
          `Pre-shipment order refunded (${input.providerRefund.id}); committed stock restored`,
          null,
        );
        await releaseCouponUsageInTx(tx, order.id, { allowPaid: true });
      }
      // Note: shipped / out_for_delivery / delivered refunds intentionally do NOT auto-restock inventory.

      if (order.status !== "refunded") {
        await tx
          .update(orders)
          .set({ status: "refunded", paymentStatus: "refunded", updatedAt: now })
          .where(and(eq(orders.id, order.id), notInArray(orders.status, ["refunded"])));

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromStatus: order.status,
          toStatus: "refunded",
          note: `Full refund processed (${input.providerRefund.id})`,
          actorType: input.actorType,
          actorId: input.actorId,
        });
      }
    }, db);

    return "processed";
  }

  if (rzpStatus === "failed") {
    await db
      .update(paymentRefunds)
      .set({
        providerRefundId: input.providerRefund.id,
        status: "failed",
        failureReason: "Razorpay marked refund as failed.",
        lockedAt: null,
        lastReconciledAt: now,
        updatedAt: now,
      })
      .where(and(eq(paymentRefunds.id, input.refundRowId), inArray(paymentRefunds.status, ["pending", "uncertain"])));

    return "failed";
  }

  await db
    .update(paymentRefunds)
    .set({
      providerRefundId: input.providerRefund.id,
      status: "pending",
      lockedAt: null,
      lastReconciledAt: now,
      updatedAt: now,
    })
    .where(and(eq(paymentRefunds.id, input.refundRowId), inArray(paymentRefunds.status, ["pending", "uncertain"])));

  return "pending";
}

/**
 * Reconciles pending/uncertain refunds and authorized/created payments for an order against Razorpay API.
 * Safe to invoke lazily on admin order detail load or recovery pre-flight.
 */
export async function reconcileOrderPaymentAndRefunds(
  orderId: number,
  db: FazccoDb = getDb(),
): Promise<{ refundsReconciled: number; paymentsReconciled: number }> {
  let refundsReconciled = 0;
  let paymentsReconciled = 0;

  const [refundRows, paymentRows, orderRows] = await Promise.all([
    db
      .select()
      .from(paymentRefunds)
      .where(and(eq(paymentRefunds.orderId, orderId), inArray(paymentRefunds.status, ["pending", "uncertain"]))),
    db
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.provider, "razorpay")))
      .orderBy(desc(payments.id))
      .limit(1),
    db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
  ]);

  const payment = paymentRows[0];
  const order = orderRows[0];
  if (!order || !payment) return { refundsReconciled, paymentsReconciled };

  for (const ref of refundRows) {
    let matched: RazorpayRefundResponse | undefined;
    if (ref.providerRefundId) {
      matched = await fetchRazorpayRefund(ref.providerRefundId);
    } else if (payment.providerPaymentId) {
      const list = await fetchRazorpayPaymentRefunds(payment.providerPaymentId);
      matched = list.find((r) => r.notes?.refundPublicId === ref.publicId);
    }

    if (matched) {
      await applyVerifiedRefundOutcome(
        {
          refundRowId: ref.id,
          providerRefund: matched,
          actorType: "system",
          actorId: null,
        },
        db,
      );
      refundsReconciled++;
    } else {
      await db
        .update(paymentRefunds)
        .set({ lastReconciledAt: new Date(), updatedAt: new Date() })
        .where(eq(paymentRefunds.id, ref.id));
    }
  }

  if (
    payment.providerOrderId &&
    (payment.status === "authorized" || payment.status === "created") &&
    order.paymentStatus !== "paid" &&
    order.paymentStatus !== "refunded"
  ) {
    const rzpPayments = await fetchRazorpayOrderPayments(payment.providerOrderId);
    const captured = rzpPayments.find((p) => p.status === "captured");
    if (captured) {
      const mismatch = validatePaymentMatch({
        order,
        payment,
        providerPaymentId: captured.id,
        providerOrderId: captured.order_id ?? undefined,
        amount: captured.amount,
        currency: captured.currency,
      });
      if (!mismatch) {
        await recordCapturedPaymentAndFinalizeOrder(
          {
            orderId: order.id,
            paymentId: payment.id,
            providerPaymentId: captured.id,
            actorType: "system",
            actorId: null,
            notePrefix: "Payment captured via Razorpay reconciliation",
          },
          db,
        );
        paymentsReconciled++;
      }
    } else if (
      payment.status === "authorized" &&
      rzpPayments.length > 0 &&
      rzpPayments.every((p) => p.status === "failed" || p.status === "refunded")
    ) {
      await withTransaction(async (tx) => {
        await tx
          .update(payments)
          .set({ status: "failed", failureReason: "Authorized payment voided or failed", updatedAt: new Date() })
          .where(and(eq(payments.id, payment.id), eq(payments.status, "authorized")));
        await tx
          .update(orders)
          .set({ paymentStatus: "failed", updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "authorized")));
      }, db);
      paymentsReconciled++;
    }
  }

  return { refundsReconciled, paymentsReconciled };
}

/**
 * Verifies and idempotently processes Razorpay webhooks (`payment.authorized`, `payment.captured`,
 * `order.paid`, `payment.failed`) with lease-based retry recovery.
 */
export async function processRazorpayWebhook(
  input: { rawBody: string; signature: string | null; eventIdHeader?: string | null },
  db: FazccoDb = getDb(),
): Promise<{ received: true; duplicate: boolean; eventType: string }> {
  verifyRazorpayWebhookSignature(input.rawBody, input.signature);

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(input.rawBody) as RazorpayWebhookPayload;
  } catch {
    throw new ValidationError("Invalid JSON webhook payload.");
  }

  const eventType = parsed.event?.trim() || "unknown";
  const providerEventId =
    input.eventIdHeader?.trim() || parsed.id?.trim() || sha256Hex(`${eventType}:${input.rawBody}`);

  const now = new Date();
  let eventRowId: number;

  try {
    const inserted = await db
      .insert(paymentEvents)
      .values({
        provider: "razorpay",
        providerEventId,
        eventType,
        status: "received",
        attempts: 0,
        payloadJson: input.rawBody,
      })
      .$returningId();
    eventRowId = inserted[0]!.id;
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;

    const existingRows = await db
      .select()
      .from(paymentEvents)
      .where(and(eq(paymentEvents.provider, "razorpay"), eq(paymentEvents.providerEventId, providerEventId)))
      .limit(1);
    const existing = existingRows[0];
    if (!existing || existing.status === "processed") {
      return { received: true, duplicate: true, eventType };
    }
    eventRowId = existing.id;
  }

  const leaseExpiredAt = new Date(now.getTime() - WEBHOOK_LEASE_MS);
  const [claimUpd] = await db
    .update(paymentEvents)
    .set({
      status: "processing",
      lockedAt: now,
      attempts: sql`${paymentEvents.attempts} + 1`,
    })
    .where(
      and(
        eq(paymentEvents.id, eventRowId),
        or(
          inArray(paymentEvents.status, ["received", "failed"]),
          and(eq(paymentEvents.status, "processing"), lte(paymentEvents.lockedAt, leaseExpiredAt)),
        ),
      ),
    );

  if (claimUpd.affectedRows !== 1) {
    throw new ConflictError("Webhook event is currently being processed.");
  }

  const paymentEntity = parsed.payload?.payment?.entity;
  const providerOrderId = paymentEntity?.order_id?.trim();
  const providerPaymentId = paymentEntity?.id?.trim();
  let linkedPaymentId: number | null = null;
  let linkedOrderId: number | null = null;

  try {
    if (
      providerOrderId &&
      (eventType === "payment.captured" || eventType === "order.paid" || eventType === "payment.authorized")
    ) {
      const paymentRows = await db
        .select()
        .from(payments)
        .where(and(eq(payments.provider, "razorpay"), eq(payments.providerOrderId, providerOrderId)))
        .limit(1);
      const payment = paymentRows[0];

      if (payment) {
        linkedPaymentId = payment.id;
        linkedOrderId = payment.orderId;

        const orderRows = await db.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
        const order = orderRows[0];

        if (order) {
          const mismatch = validatePaymentMatch({
            order,
            payment,
            providerPaymentId,
            providerOrderId,
            amount: paymentEntity?.amount,
            currency: paymentEntity?.currency,
          });

          if (mismatch) {
            await recordPaymentMismatchAudit(
              {
                source: "webhook",
                order,
                payment,
                mismatchCategory: mismatch.category,
                providerPaymentId,
                observedProviderOrderId: providerOrderId,
                observedAmountPaise: paymentEntity?.amount,
                observedCurrency: paymentEntity?.currency,
                actorId: providerEventId,
                webhookEventType: eventType,
              },
              db,
            );
            throw new ConflictError(mismatch.message);
          }

          if (eventType === "payment.authorized") {
            await recordAuthorizedPaymentInTx(
              {
                orderId: order.id,
                paymentId: payment.id,
                providerPaymentId: providerPaymentId!,
              },
              db,
            );
          } else {
            const entityStatus = paymentEntity?.status?.trim().toLowerCase();
            if (entityStatus && entityStatus !== "captured") {
              throw new ConflictError(
                `Webhook ${eventType} has non-captured payment status "${entityStatus}".`,
              );
            }
            await recordCapturedPaymentAndFinalizeOrder(
              {
                orderId: order.id,
                paymentId: payment.id,
                providerPaymentId: providerPaymentId!,
                actorType: "webhook",
                actorId: providerEventId,
                notePrefix: "Payment confirmed via Razorpay webhook",
              },
              db,
            );
          }
        }
      }
    } else if (providerOrderId && eventType === "payment.failed") {
      await withTransaction(async (tx) => {
        const paymentRows = await tx
          .select()
          .from(payments)
          .where(and(eq(payments.provider, "razorpay"), eq(payments.providerOrderId, providerOrderId)))
          .limit(1);
        const payment = paymentRows[0];
        if (!payment) return;

        linkedPaymentId = payment.id;
        linkedOrderId = payment.orderId;

        const orderRows = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
        const order = orderRows[0];
        if (!order) return;

        // Never downgrade a captured/paid/refunded payment on out-of-order payment.failed
        if (
          payment.status !== "captured" &&
          payment.status !== "refunded" &&
          order.paymentStatus !== "paid" &&
          order.paymentStatus !== "refunded"
        ) {
          await tx
            .update(payments)
            .set({
              providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
              status: "failed",
              failureReason: paymentEntity?.error_description?.slice(0, 250) || "Payment failed",
              updatedAt: new Date(),
            })
            .where(and(eq(payments.id, payment.id), notInArray(payments.status, ["captured", "refunded"])));

          await tx
            .update(orders)
            .set({ paymentStatus: "failed", updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), notInArray(orders.paymentStatus, ["paid", "refunded"])));
        }
      }, db);
    } else if (eventType === "refund.processed" || eventType === "refund.failed") {
      const refundEntity = parsed.payload?.refund?.entity;
      const providerRefundId = refundEntity?.id?.trim();
      const refundPaymentId = refundEntity?.payment_id?.trim();
      const notePublicId = refundEntity?.notes?.refundPublicId?.trim();

      if (providerRefundId) {
        let refRows = await db
          .select()
          .from(paymentRefunds)
          .where(eq(paymentRefunds.providerRefundId, providerRefundId))
          .limit(1);

        if (refRows.length === 0 && notePublicId) {
          refRows = await db
            .select()
            .from(paymentRefunds)
            .where(eq(paymentRefunds.publicId, notePublicId))
            .limit(1);
        }

        const ref = refRows[0];
        if (ref) {
          linkedPaymentId = ref.paymentId;
          linkedOrderId = ref.orderId;

          const [payRows, ordRows] = await Promise.all([
            db.select().from(payments).where(eq(payments.id, ref.paymentId)).limit(1),
            db.select().from(orders).where(eq(orders.id, ref.orderId)).limit(1),
          ]);
          const pay = payRows[0];
          const ord = ordRows[0];

          if (refundPaymentId && pay?.providerPaymentId && refundPaymentId !== pay.providerPaymentId) {
            if (ord && pay) {
              await recordPaymentMismatchAudit(
                {
                  source: "webhook",
                  order: ord,
                  payment: pay,
                  mismatchCategory: "refund_payment_id_mismatch",
                  providerPaymentId: refundPaymentId,
                  observedProviderOrderId: pay.providerOrderId ?? undefined,
                  observedAmountPaise: refundEntity?.amount,
                  observedCurrency: refundEntity?.currency,
                  actorId: providerEventId,
                  webhookEventType: eventType,
                },
                db,
              );
            }
            throw new ConflictError("Refund webhook payment ID does not match the stored payment.");
          }

          await applyVerifiedRefundOutcome(
            {
              refundRowId: ref.id,
              providerRefund: {
                id: providerRefundId,
                entity: "refund",
                amount: refundEntity?.amount ?? ref.amountPaise,
                currency: refundEntity?.currency ?? ref.currency,
                payment_id: refundPaymentId || pay?.providerPaymentId || "",
                status: eventType === "refund.processed" ? "processed" : "failed",
                notes: refundEntity?.notes,
              },
              actorType: "webhook",
              actorId: providerEventId,
            },
            db,
          );
        }
      }
    }

    await db
      .update(paymentEvents)
      .set({
        status: "processed",
        paymentId: linkedPaymentId,
        orderId: linkedOrderId,
        lastError: null,
        processedAt: new Date(),
      })
      .where(eq(paymentEvents.id, eventRowId));

    return { received: true, duplicate: false, eventType };
  } catch (err) {
    await db
      .update(paymentEvents)
      .set({
        status: "failed",
        paymentId: linkedPaymentId,
        orderId: linkedOrderId,
        lastError: sanitizePaymentError(err),
      })
      .where(eq(paymentEvents.id, eventRowId))
      .catch(() => undefined);
    throw err;
  }
}

export type CategoryReconcileStats = {
  inspected: number;
  reconciled: number;
  skipped: number;
  failed: number;
};

export type DailyReconciliationSummary = {
  status: "completed" | "partial_budget_reached";
  startedAt: string;
  finishedAt: string;
  budgetReached: boolean;
  categories: {
    capturedPayments: CategoryReconcileStats;
    authorizedPayments: CategoryReconcileStats;
    refunds: CategoryReconcileStats;
    webhookEvents: CategoryReconcileStats;
  };
};

async function reprocessStoredWebhookEvent(
  eventRow: { id: number; providerEventId: string; eventType: string; payloadJson: string },
  now: Date,
  db: FazccoDb,
): Promise<"reconciled" | "skipped"> {
  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(eventRow.payloadJson) as RazorpayWebhookPayload;
  } catch {
    throw new ValidationError("Stored webhook payload is not valid JSON.");
  }

  const leaseExpiredAt = new Date(now.getTime() - WEBHOOK_LEASE_MS);
  const [claimUpd] = await db
    .update(paymentEvents)
    .set({
      status: "processing",
      lockedAt: now,
      attempts: sql`${paymentEvents.attempts} + 1`,
    })
    .where(
      and(
        eq(paymentEvents.id, eventRow.id),
        or(
          inArray(paymentEvents.status, ["received", "failed"]),
          and(eq(paymentEvents.status, "processing"), lte(paymentEvents.lockedAt, leaseExpiredAt)),
        ),
      ),
    );

  if (claimUpd.affectedRows !== 1) {
    return "skipped";
  }

  const eventType = eventRow.eventType;
  const providerEventId = eventRow.providerEventId;
  const paymentEntity = parsed.payload?.payment?.entity;
  const providerOrderId = paymentEntity?.order_id?.trim();
  const providerPaymentId = paymentEntity?.id?.trim();
  let linkedPaymentId: number | null = null;
  let linkedOrderId: number | null = null;

  try {
    if (
      providerOrderId &&
      (eventType === "payment.captured" || eventType === "order.paid" || eventType === "payment.authorized")
    ) {
      const paymentRows = await db
        .select()
        .from(payments)
        .where(and(eq(payments.provider, "razorpay"), eq(payments.providerOrderId, providerOrderId)))
        .limit(1);
      const payment = paymentRows[0];

      if (payment) {
        linkedPaymentId = payment.id;
        linkedOrderId = payment.orderId;
        const orderRows = await db.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
        const order = orderRows[0];

        if (order) {
          const mismatch = validatePaymentMatch({
            order,
            payment,
            providerPaymentId,
            providerOrderId,
            amount: paymentEntity?.amount,
            currency: paymentEntity?.currency,
          });
          if (mismatch) {
            await recordPaymentMismatchAudit(
              {
                source: "webhook",
                order,
                payment,
                mismatchCategory: mismatch.category,
                providerPaymentId,
                observedProviderOrderId: providerOrderId,
                observedAmountPaise: paymentEntity?.amount,
                observedCurrency: paymentEntity?.currency,
                actorId: providerEventId,
                webhookEventType: eventType,
              },
              db,
            );
            throw new ConflictError(mismatch.message);
          }

          if (eventType === "payment.authorized") {
            await recordAuthorizedPaymentInTx(
              { orderId: order.id, paymentId: payment.id, providerPaymentId: providerPaymentId! },
              db,
            );
          } else {
            const entityStatus = paymentEntity?.status?.trim().toLowerCase();
            if (entityStatus && entityStatus !== "captured") {
              throw new ConflictError(`Webhook ${eventType} has non-captured payment status "${entityStatus}".`);
            }
            await recordCapturedPaymentAndFinalizeOrder(
              {
                orderId: order.id,
                paymentId: payment.id,
                providerPaymentId: providerPaymentId!,
                actorType: "webhook",
                actorId: providerEventId,
                notePrefix: "Payment confirmed via Razorpay webhook",
              },
              db,
            );
          }
        }
      }
    } else if (providerOrderId && eventType === "payment.failed") {
      await withTransaction(async (tx) => {
        const paymentRows = await tx
          .select()
          .from(payments)
          .where(and(eq(payments.provider, "razorpay"), eq(payments.providerOrderId, providerOrderId)))
          .limit(1);
        const payment = paymentRows[0];
        if (!payment) return;

        linkedPaymentId = payment.id;
        linkedOrderId = payment.orderId;
        const orderRows = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
        const order = orderRows[0];
        if (!order) return;

        if (
          payment.status !== "captured" &&
          payment.status !== "refunded" &&
          order.paymentStatus !== "paid" &&
          order.paymentStatus !== "refunded"
        ) {
          await tx
            .update(payments)
            .set({
              providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
              status: "failed",
              failureReason: paymentEntity?.error_description?.slice(0, 250) || "Payment failed",
              updatedAt: new Date(),
            })
            .where(and(eq(payments.id, payment.id), notInArray(payments.status, ["captured", "refunded"])));

          await tx
            .update(orders)
            .set({ paymentStatus: "failed", updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), notInArray(orders.paymentStatus, ["paid", "refunded"])));
        }
      }, db);
    } else if (eventType === "refund.processed" || eventType === "refund.failed") {
      const refundEntity = parsed.payload?.refund?.entity;
      const providerRefundId = refundEntity?.id?.trim();
      const refundPaymentId = refundEntity?.payment_id?.trim();
      const notePublicId = refundEntity?.notes?.refundPublicId?.trim();

      if (providerRefundId) {
        let refRows = await db
          .select()
          .from(paymentRefunds)
          .where(eq(paymentRefunds.providerRefundId, providerRefundId))
          .limit(1);

        if (refRows.length === 0 && notePublicId) {
          refRows = await db
            .select()
            .from(paymentRefunds)
            .where(eq(paymentRefunds.publicId, notePublicId))
            .limit(1);
        }

        const ref = refRows[0];
        if (ref) {
          linkedPaymentId = ref.paymentId;
          linkedOrderId = ref.orderId;
          const [payRows, ordRows] = await Promise.all([
            db.select().from(payments).where(eq(payments.id, ref.paymentId)).limit(1),
            db.select().from(orders).where(eq(orders.id, ref.orderId)).limit(1),
          ]);
          const pay = payRows[0];
          const ord = ordRows[0];

          if (refundPaymentId && pay?.providerPaymentId && refundPaymentId !== pay.providerPaymentId) {
            if (ord && pay) {
              await recordPaymentMismatchAudit(
                {
                  source: "webhook",
                  order: ord,
                  payment: pay,
                  mismatchCategory: "refund_payment_id_mismatch",
                  providerPaymentId: refundPaymentId,
                  observedProviderOrderId: pay.providerOrderId ?? undefined,
                  observedAmountPaise: refundEntity?.amount,
                  observedCurrency: refundEntity?.currency,
                  actorId: providerEventId,
                  webhookEventType: eventType,
                },
                db,
              );
            }
            throw new ConflictError("Refund webhook payment ID does not match the stored payment.");
          }

          await applyVerifiedRefundOutcome(
            {
              refundRowId: ref.id,
              providerRefund: {
                id: providerRefundId,
                entity: "refund",
                amount: refundEntity?.amount ?? ref.amountPaise,
                currency: refundEntity?.currency ?? ref.currency,
                payment_id: refundPaymentId || pay?.providerPaymentId || "",
                status: eventType === "refund.processed" ? "processed" : "failed",
                notes: refundEntity?.notes,
              },
              actorType: "webhook",
              actorId: providerEventId,
            },
            db,
          );
        }
      }
    }

    await db
      .update(paymentEvents)
      .set({
        status: "processed",
        paymentId: linkedPaymentId,
        orderId: linkedOrderId,
        lastError: null,
        processedAt: new Date(),
      })
      .where(eq(paymentEvents.id, eventRow.id));

    return "reconciled";
  } catch (err) {
    await db
      .update(paymentEvents)
      .set({
        status: "failed",
        paymentId: linkedPaymentId,
        orderId: linkedOrderId,
        lastError: sanitizePaymentError(err),
      })
      .where(eq(paymentEvents.id, eventRow.id))
      .catch(() => undefined);
    throw err;
  }
}

/**
 * Bounded, idempotent daily payment reconciliation job (max 20 records per category,
 * bounded execution budget). Never exposes PII, secrets, or provider payloads.
 */
export async function reconcilePaymentsDaily(
  opts: { limitPerCategory?: number; timeBudgetMs?: number; now?: Date } = {},
  db: FazccoDb = getDb(),
): Promise<DailyReconciliationSummary> {
  const limitPerCategory = Math.max(1, Math.min(20, opts.limitPerCategory ?? 20));
  const timeBudgetMs = Math.max(500, Math.min(45_000, opts.timeBudgetMs ?? 20_000));
  const startedMs = Date.now();
  const startedAt = new Date(startedMs);
  const now = opts.now ?? startedAt;
  let budgetReached = false;

  const isBudgetExhausted = () => {
    if (Date.now() - startedMs >= timeBudgetMs) {
      budgetReached = true;
      return true;
    }
    return false;
  };

  const capturedStats: CategoryReconcileStats = { inspected: 0, reconciled: 0, skipped: 0, failed: 0 };
  const authorizedStats: CategoryReconcileStats = { inspected: 0, reconciled: 0, skipped: 0, failed: 0 };
  const refundStats: CategoryReconcileStats = { inspected: 0, reconciled: 0, skipped: 0, failed: 0 };
  const webhookStats: CategoryReconcileStats = { inspected: 0, reconciled: 0, skipped: 0, failed: 0 };

  // Category A: Captured payments awaiting inventory finalization
  if (!isBudgetExhausted()) {
    const capturedRows = await db
      .select({
        paymentId: payments.id,
        orderId: payments.orderId,
        providerPaymentId: payments.providerPaymentId,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .where(
        and(
          eq(payments.provider, "razorpay"),
          eq(payments.status, "captured"),
          inArray(orders.status, ["pending_payment", "cancelled"]),
        ),
      )
      .orderBy(asc(payments.id))
      .limit(limitPerCategory);

    for (const row of capturedRows) {
      if (isBudgetExhausted()) break;
      capturedStats.inspected++;
      try {
        if (!row.providerPaymentId) {
          capturedStats.skipped++;
          continue;
        }
        await recordCapturedPaymentAndFinalizeOrder(
          {
            orderId: row.orderId,
            paymentId: row.paymentId,
            providerPaymentId: row.providerPaymentId,
            actorType: "system",
            actorId: null,
            notePrefix: "Payment finalized via daily reconciliation",
          },
          db,
        );
        capturedStats.reconciled++;
      } catch {
        capturedStats.failed++;
        console.error("[reconcile-payments] captured payment finalization failed");
      }
    }
  }

  // Category B: Authorized payments
  if (!isBudgetExhausted()) {
    const authorizedRows = await db
      .select({
        paymentId: payments.id,
        orderId: payments.orderId,
        providerOrderId: payments.providerOrderId,
        providerPaymentId: payments.providerPaymentId,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .where(
        and(
          eq(payments.provider, "razorpay"),
          eq(payments.status, "authorized"),
          notInArray(orders.paymentStatus, ["paid", "refunded"]),
        ),
      )
      .orderBy(asc(payments.updatedAt), asc(payments.id))
      .limit(limitPerCategory);

    for (const row of authorizedRows) {
      if (isBudgetExhausted()) break;
      authorizedStats.inspected++;
      try {
        const orderRows = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
        const paymentRows = await db.select().from(payments).where(eq(payments.id, row.paymentId)).limit(1);
        const order = orderRows[0];
        const payment = paymentRows[0];
        if (!order || !payment) {
          authorizedStats.skipped++;
          continue;
        }

        const rzpPayments = row.providerPaymentId
          ? [await fetchRazorpayPayment(row.providerPaymentId)]
          : row.providerOrderId
            ? await fetchRazorpayOrderPayments(row.providerOrderId)
            : [];

        const captured = rzpPayments.find((p) => p.status === "captured");
        if (captured) {
          const mismatch = validatePaymentMatch({
            order,
            payment,
            providerPaymentId: captured.id,
            providerOrderId: captured.order_id ?? undefined,
            amount: captured.amount,
            currency: captured.currency,
          });
          if (mismatch) {
            await recordPaymentMismatchAudit(
              {
                source: "webhook",
                order,
                payment,
                mismatchCategory: mismatch.category,
                providerPaymentId: captured.id,
                observedProviderOrderId: captured.order_id ?? undefined,
                observedAmountPaise: captured.amount,
                observedCurrency: captured.currency,
                actorId: null,
              },
              db,
            );
            authorizedStats.failed++;
            continue;
          }
          await recordCapturedPaymentAndFinalizeOrder(
            {
              orderId: order.id,
              paymentId: payment.id,
              providerPaymentId: captured.id,
              actorType: "system",
              actorId: null,
              notePrefix: "Authorized payment captured via daily reconciliation",
            },
            db,
          );
          authorizedStats.reconciled++;
        } else if (
          rzpPayments.length > 0 &&
          rzpPayments.every((p) => p.status === "failed" || p.status === "refunded")
        ) {
          await withTransaction(async (tx) => {
            await tx
              .update(payments)
              .set({ status: "failed", failureReason: "Authorized payment voided or failed", updatedAt: now })
              .where(and(eq(payments.id, payment.id), eq(payments.status, "authorized")));
            await tx
              .update(orders)
              .set({ paymentStatus: "failed", updatedAt: now })
              .where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "authorized")));
          }, db);
          authorizedStats.reconciled++;
        } else {
          authorizedStats.skipped++;
        }
      } catch {
        authorizedStats.failed++;
        console.error("[reconcile-payments] authorized payment reconciliation failed");
      }
    }
  }

  // Category C: Pending or uncertain refunds (excluding active 2-minute leases)
  if (!isBudgetExhausted()) {
    const refundLeaseCutoff = new Date(now.getTime() - REFUND_LEASE_MS);
    const refundRows = await db
      .select({
        id: paymentRefunds.id,
        publicId: paymentRefunds.publicId,
        paymentId: paymentRefunds.paymentId,
        providerRefundId: paymentRefunds.providerRefundId,
      })
      .from(paymentRefunds)
      .where(
        and(
          inArray(paymentRefunds.status, ["pending", "uncertain"]),
          or(sql`${paymentRefunds.lockedAt} IS NULL`, lte(paymentRefunds.lockedAt, refundLeaseCutoff)),
        ),
      )
      .orderBy(asc(paymentRefunds.updatedAt), asc(paymentRefunds.id))
      .limit(limitPerCategory);

    for (const ref of refundRows) {
      if (isBudgetExhausted()) break;
      refundStats.inspected++;
      try {
        let matched: RazorpayRefundResponse | undefined;
        if (ref.providerRefundId) {
          matched = await fetchRazorpayRefund(ref.providerRefundId);
        } else {
          const payRows = await db
            .select({ providerPaymentId: payments.providerPaymentId })
            .from(payments)
            .where(eq(payments.id, ref.paymentId))
            .limit(1);
          const providerPaymentId = payRows[0]?.providerPaymentId;
          if (providerPaymentId) {
            const list = await fetchRazorpayPaymentRefunds(providerPaymentId);
            matched = list.find((r) => r.notes?.refundPublicId === ref.publicId);
          }
        }

        if (!matched) {
          await db
            .update(paymentRefunds)
            .set({ lastReconciledAt: now, updatedAt: now })
            .where(eq(paymentRefunds.id, ref.id));
          refundStats.skipped++;
          continue;
        }

        const outcome = await applyVerifiedRefundOutcome(
          {
            refundRowId: ref.id,
            providerRefund: matched,
            actorType: "system",
            actorId: null,
          },
          db,
        );
        if (outcome === "pending") {
          refundStats.skipped++;
        } else {
          refundStats.reconciled++;
        }
      } catch {
        refundStats.failed++;
        console.error("[reconcile-payments] refund reconciliation failed");
      }
    }
  }

  // Category D: Failed or expired-processing webhook events
  if (!isBudgetExhausted()) {
    const webhookLeaseCutoff = new Date(now.getTime() - WEBHOOK_LEASE_MS);
    const eventRows = await db
      .select({
        id: paymentEvents.id,
        providerEventId: paymentEvents.providerEventId,
        eventType: paymentEvents.eventType,
        payloadJson: paymentEvents.payloadJson,
      })
      .from(paymentEvents)
      .where(
        and(
          eq(paymentEvents.provider, "razorpay"),
          or(
            and(eq(paymentEvents.status, "failed"), lt(paymentEvents.attempts, MAX_WEBHOOK_RETRY_ATTEMPTS)),
            and(eq(paymentEvents.status, "processing"), lte(paymentEvents.lockedAt, webhookLeaseCutoff)),
          ),
        ),
      )
      .orderBy(asc(paymentEvents.id))
      .limit(limitPerCategory);

    for (const ev of eventRows) {
      if (isBudgetExhausted()) break;
      webhookStats.inspected++;
      try {
        const res = await reprocessStoredWebhookEvent(ev, now, db);
        if (res === "skipped") {
          webhookStats.skipped++;
        } else {
          webhookStats.reconciled++;
        }
      } catch {
        webhookStats.failed++;
        console.error("[reconcile-payments] webhook event reprocessing failed");
      }
    }
  }

  return {
    status: budgetReached ? "partial_budget_reached" : "completed",
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    budgetReached,
    categories: {
      capturedPayments: capturedStats,
      authorizedPayments: authorizedStats,
      refunds: refundStats,
      webhookEvents: webhookStats,
    },
  };
}

/**
 * Authoritative server-side lookup for `/checkout/success`, `/checkout/failed`, and `/checkout/pending`.
 * Returns `null` if the caller is not authorized or the order does not exist.
 */
export async function getCheckoutOrderOutcome(
  input: { orderNumber?: string; trackingToken?: string | null; userId?: number | null },
  db: FazccoDb = getDb(),
): Promise<{
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: "razorpay" | "cod";
  totalPaise: number;
  currency: string;
} | null> {
  if (!input.orderNumber?.trim()) return null;
  try {
    const order = await loadAuthorizedOrder(
      { orderNumber: input.orderNumber, trackingToken: input.trackingToken, userId: input.userId },
      db,
    );
    const payRows = await db
      .select({ provider: payments.provider })
      .from(payments)
      .where(eq(payments.orderId, order.id))
      .orderBy(desc(payments.id))
      .limit(1);
    const paymentMethod = payRows[0]?.provider === "cod" ? "cod" : "razorpay";
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod,
      totalPaise: order.totalPaise,
      currency: order.currency,
    };
  } catch {
    return null;
  }
}
