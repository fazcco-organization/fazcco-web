import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { commitOrderReservationsInTx } from "@/features/inventory/service";
import { sha256Hex } from "@/lib/auth/tokens";
import { getDb, isDuplicateKeyError, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import {
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  paymentEvents,
  payments,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/db/schema";
import { getServerEnv } from "@/lib/env";
import { AuthenticationError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  createRazorpayOrder,
  fetchRazorpayPayment,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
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

/**
 * Creates (or reuses an active) server-side Razorpay order for a pending application order.
 * Amount and currency are ALWAYS read from the server-persisted `orders` row.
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

  const order = await loadAuthorizedOrder(input, db);

  if (order.paymentStatus === "paid") {
    throw new ConflictError("This order has already been paid.");
  }
  if (order.status !== "pending_payment") {
    throw new ConflictError(`Order cannot be paid in status "${order.status}".`);
  }
  if (order.reservationExpiresAt && order.reservationExpiresAt.getTime() <= Date.now()) {
    throw new ConflictError("Your order reservation has expired. Please place a new order.");
  }

  const [existingPayments, addrRows] = await Promise.all([
    db
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, order.id), eq(payments.provider, "razorpay")))
      .orderBy(desc(payments.id))
      .limit(1),
    db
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
      keyId: publicKeyId,
      razorpayOrderId: existing.providerOrderId,
      amountPaise: order.totalPaise,
      currency: order.currency,
      orderNumber: order.orderNumber,
      prefill,
    };
  }

  const rzpOrder = await createRazorpayOrder({
    amountPaise: order.totalPaise,
    currency: order.currency,
    receipt: order.orderNumber,
    notes: { orderNumber: order.orderNumber, orderPublicId: order.publicId },
  });

  await db.insert(payments).values({
    publicId: ulid(),
    orderId: order.id,
    provider: "razorpay",
    providerOrderId: rzpOrder.id,
    amountPaise: order.totalPaise,
    currency: order.currency,
    status: "created",
  });

  return {
    keyId: publicKeyId,
    razorpayOrderId: rzpOrder.id,
    amountPaise: order.totalPaise,
    currency: order.currency,
    orderNumber: order.orderNumber,
    prefill,
  };
}

/**
 * Verifies Razorpay Checkout signature + fetches authoritative payment status from Razorpay API,
 * then atomically marks the order paid, transitions `pending_payment -> confirmed`, and commits
 * reserved inventory.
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
  if (rzpPayment.order_id !== input.razorpayOrderId) {
    throw new ConflictError("Razorpay payment does not belong to the expected order.");
  }
  if (rzpPayment.amount !== authorizedOrder.totalPaise || rzpPayment.currency !== authorizedOrder.currency) {
    throw new ConflictError("Payment amount or currency does not match the order total.");
  }
  if (rzpPayment.status !== "captured" && rzpPayment.status !== "authorized") {
    throw new ConflictError(`Payment is not completed (status: ${rzpPayment.status}).`);
  }

  return withTransaction(async (tx) => {
    const orderRows = await tx.select().from(orders).where(eq(orders.id, authorizedOrder.id)).limit(1);
    const order = orderRows[0]!;

    const paymentRows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, order.id), eq(payments.providerOrderId, input.razorpayOrderId)))
      .limit(1);
    const payment = paymentRows[0];
    if (!payment) {
      throw new NotFoundError("Payment record for this Razorpay order was not found.");
    }

    if (order.paymentStatus === "paid") {
      if (payment.providerPaymentId === input.razorpayPaymentId) {
        return {
          orderNumber: order.orderNumber,
          status: order.status,
          paymentStatus: order.paymentStatus,
          alreadyProcessed: true,
        };
      }
      throw new ConflictError("Order has already been paid with a different payment.");
    }

    if (order.status !== "pending_payment") {
      throw new ConflictError(`Order cannot be confirmed from status "${order.status}".`);
    }

    const mappedPaymentStatus = rzpPayment.status === "captured" ? "captured" : "authorized";
    const [payUpd] = await tx
      .update(payments)
      .set({
        providerPaymentId: input.razorpayPaymentId,
        status: mappedPaymentStatus,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id));

    if (payUpd.affectedRows !== 1) {
      throw new ConflictError("Payment record updated concurrently.");
    }

    const [ordUpd] = await tx
      .update(orders)
      .set({
        paymentStatus: "paid",
        status: "confirmed",
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending_payment")));

    if (ordUpd.affectedRows !== 1) {
      throw new ConflictError("Order status changed concurrently.");
    }

    const items = await tx
      .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    await commitOrderReservationsInTx(tx, {
      orderId: order.id,
      expectedItems: items,
      actorAdminId: null,
    });

    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromStatus: "pending_payment",
      toStatus: "confirmed",
      note: `Payment verified via Razorpay (${input.razorpayPaymentId})`,
      actorType: "system",
      actorId: null,
    });

    return {
      orderNumber: order.orderNumber,
      status: "confirmed" as OrderStatus,
      paymentStatus: "paid" as PaymentStatus,
      alreadyProcessed: false,
    };
  }, db);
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
  };
};

/**
 * Verifies and idempotently processes Razorpay webhooks (`payment.captured`, `order.paid`, `payment.failed`).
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

  let eventRowId: number;
  try {
    const inserted = await db
      .insert(paymentEvents)
      .values({
        provider: "razorpay",
        providerEventId,
        eventType,
        payloadJson: input.rawBody,
      })
      .$returningId();
    eventRowId = inserted[0]!.id;
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return { received: true, duplicate: true, eventType };
    }
    throw err;
  }

  const paymentEntity = parsed.payload?.payment?.entity;
  const providerOrderId = paymentEntity?.order_id?.trim();
  const providerPaymentId = paymentEntity?.id?.trim();

  if (providerOrderId && (eventType === "payment.captured" || eventType === "order.paid")) {
    await withTransaction(async (tx) => {
      const paymentRows = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.provider, "razorpay"), eq(payments.providerOrderId, providerOrderId)))
        .limit(1);
      const payment = paymentRows[0];
      if (!payment) return;

      const orderRows = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
      const order = orderRows[0];
      if (!order) return;

      if (
        typeof paymentEntity?.amount === "number" &&
        (paymentEntity.amount !== order.totalPaise || paymentEntity.currency !== order.currency)
      ) {
        return;
      }

      if (order.paymentStatus !== "paid") {
        await tx
          .update(payments)
          .set({
            providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
            status: "captured",
            updatedAt: new Date(),
          })
          .where(eq(payments.id, payment.id));

        if (order.status === "pending_payment") {
          const [ordUpd] = await tx
            .update(orders)
            .set({ paymentStatus: "paid", status: "confirmed", updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), eq(orders.status, "pending_payment")));

          if (ordUpd.affectedRows === 1) {
            const items = await tx
              .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
              .from(orderItems)
              .where(eq(orderItems.orderId, order.id));

            await commitOrderReservationsInTx(tx, {
              orderId: order.id,
              expectedItems: items,
              actorAdminId: null,
            });

            await tx.insert(orderStatusHistory).values({
              orderId: order.id,
              fromStatus: "pending_payment",
              toStatus: "confirmed",
              note: `Payment confirmed via Razorpay webhook (${providerPaymentId ?? providerOrderId})`,
              actorType: "webhook",
              actorId: providerEventId,
            });
          }
        }
      }

      await tx
        .update(paymentEvents)
        .set({ paymentId: payment.id, orderId: order.id, processedAt: new Date() })
        .where(eq(paymentEvents.id, eventRowId));
    }, db);
  } else if (providerOrderId && eventType === "payment.failed") {
    await withTransaction(async (tx) => {
      const paymentRows = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.provider, "razorpay"), eq(payments.providerOrderId, providerOrderId)))
        .limit(1);
      const payment = paymentRows[0];
      if (!payment) return;

      const orderRows = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
      const order = orderRows[0];
      if (!order) return;

      if (order.paymentStatus === "pending") {
        await tx
          .update(payments)
          .set({
            providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
            status: "failed",
            failureReason: paymentEntity?.error_description?.slice(0, 250) || "Payment failed",
            updatedAt: new Date(),
          })
          .where(eq(payments.id, payment.id));

        await tx
          .update(orders)
          .set({ paymentStatus: "failed", updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "pending")));
      }

      await tx
        .update(paymentEvents)
        .set({ paymentId: payment.id, orderId: order.id, processedAt: new Date() })
        .where(eq(paymentEvents.id, eventRowId));
    }, db);
  } else {
    await db.update(paymentEvents).set({ processedAt: new Date() }).where(eq(paymentEvents.id, eventRowId));
  }

  return { received: true, duplicate: false, eventType };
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
  totalPaise: number;
  currency: string;
} | null> {
  if (!input.orderNumber?.trim()) return null;
  try {
    const order = await loadAuthorizedOrder(
      { orderNumber: input.orderNumber, trackingToken: input.trackingToken, userId: input.userId },
      db,
    );
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      totalPaise: order.totalPaise,
      currency: order.currency,
    };
  } catch {
    return null;
  }
}
