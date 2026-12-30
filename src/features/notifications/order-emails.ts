import "server-only";
import { and, asc, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { isDuplicateKeyError, getDb, type FazccoDb } from "@/lib/db";
import {
  notifications,
  orderAddresses,
  orderItems,
  orders,
  payments,
  users,
  type OrderStatus,
} from "@/lib/db/schema";
import { resolveSiteUrl } from "@/config/site";
import { getStoreProfile } from "@/features/settings/service";
import { sendBrevoEmail } from "@/lib/email/brevo";
import { getServerEnv, isOrderEmailConfigured, isProduction } from "@/lib/env";
import { ulid } from "@/lib/ulid";
import {
  renderOrderStatusEmail,
  type OrderEmailPayload,
  type OrderEmailTemplateName,
} from "./order-email-templates";

export const MAX_NOTIFICATION_ATTEMPTS = 5;
const CLAIM_LEASE_MS = 5 * 60_000;

const emailValidator = z.string().trim().email();

export function getOrderEmailTemplate(status: OrderStatus): OrderEmailTemplateName | null {
  switch (status) {
    case "confirmed":
      return "order_confirmed";
    case "shipped":
      return "order_shipped";
    case "delivered":
      return "order_delivered";
    default:
      return null;
  }
}

export function buildOrderEmailEventKey(orderNumber: string, status: OrderStatus): string {
  return `order_status:${orderNumber.trim().toUpperCase()}:${status}`;
}

export type NotifyOrderStatusInput = {
  orderNumber: string;
  toStatus: OrderStatus;
  fromStatus?: OrderStatus | null;
  trackingId?: string | null;
  courierName?: string | null;
  estimatedDeliveryDate?: string | null;
};

export type NotifyOrderStatusResult = {
  enqueued: boolean;
  sent: boolean;
  reason: string;
};

function computeBackoffMs(attempts: number): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(60 * 60_000, 60_000 * Math.pow(2, exponent));
}

async function loadOrderEmailContext(
  orderNumber: string,
  input: NotifyOrderStatusInput,
  db: FazccoDb,
): Promise<{ recipient: string; customerName: string; payload: OrderEmailPayload } | { skipReason: string }> {
  const normalized = orderNumber.trim().toUpperCase();
  const orderRows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      currency: orders.currency,
      subtotalPaise: orders.subtotalPaise,
      discountPaise: orders.discountPaise,
      shippingPaise: orders.shippingPaise,
      taxPaise: orders.taxPaise,
      totalPaise: orders.totalPaise,
      guestEmail: orders.guestEmail,
      courierName: orders.courierName,
      trackingId: orders.trackingId,
      trackingUrl: orders.trackingUrl,
      estimatedDeliveryDate: orders.estimatedDeliveryDate,
      userEmail: users.email,
      userName: users.name,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .leftJoin(users, eq(orders.userId, users.id))
    .where(eq(orders.orderNumber, normalized))
    .limit(1);

  const orderRow = orderRows[0];
  if (!orderRow) {
    return { skipReason: "order_not_found" };
  }

  const [itemRows, addrRows, paymentRows] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, orderRow.id)),
    db
      .select()
      .from(orderAddresses)
      .where(and(eq(orderAddresses.orderId, orderRow.id), eq(orderAddresses.kind, "shipping")))
      .limit(1),
    db
      .select({ provider: payments.provider })
      .from(payments)
      .where(eq(payments.orderId, orderRow.id))
      .orderBy(desc(payments.createdAt), desc(payments.id))
      .limit(1),
  ]);

  const addrRow = addrRows[0] ?? null;
  const rawRecipient = (orderRow.userEmail ?? orderRow.guestEmail ?? addrRow?.email ?? "").trim().toLowerCase();
  const parsedEmail = emailValidator.safeParse(rawRecipient);
  if (!parsedEmail.success) {
    console.warn("[order-email] Skipping notification: missing or invalid recipient email", {
      orderNumber: orderRow.orderNumber,
      toStatus: input.toStatus,
    });
    return { skipReason: "invalid_recipient" };
  }

  const customerName = (orderRow.userName ?? addrRow?.fullName ?? "Customer").trim() || "Customer";
  const paymentMethod: "cod" | "razorpay" = paymentRows[0]?.provider === "cod" ? "cod" : "razorpay";

  const trackingId = input.trackingId?.trim() || orderRow.trackingId?.trim() || null;
  const courierName = input.courierName?.trim() || orderRow.courierName?.trim() || null;
  const trackingUrl = orderRow.trackingUrl?.trim() || null;
  const estimatedDeliveryDate =
    input.estimatedDeliveryDate?.trim() || orderRow.estimatedDeliveryDate?.trim() || null;

  if (input.toStatus === "shipped" && (!trackingId || !courierName)) {
    console.warn("[order-email] Shipped notification missing courier tracking details", {
      orderNumber: orderRow.orderNumber,
      hasTrackingId: Boolean(trackingId),
      hasCourierName: Boolean(courierName),
    });
  }

  const env = getServerEnv();
  const siteUrl = resolveSiteUrl(env.NEXT_PUBLIC_SITE_URL, {
    requireCanonical: isProduction(),
  });
  const storeProfile = await getStoreProfile();

  const payload: OrderEmailPayload = {
    orderNumber: orderRow.orderNumber,
    orderDateIso:
      orderRow.createdAt instanceof Date ? orderRow.createdAt.toISOString() : String(orderRow.createdAt),
    customerName,
    paymentMethod,
    currency: orderRow.currency,
    subtotalPaise: orderRow.subtotalPaise,
    discountPaise: orderRow.discountPaise,
    shippingPaise: orderRow.shippingPaise,
    taxPaise: orderRow.taxPaise,
    totalPaise: orderRow.totalPaise,
    items: itemRows.map((item) => ({
      productName: item.productNameSnapshot,
      variantLabel: item.variantLabelSnapshot,
      quantity: item.quantity,
      lineTotalPaise: item.lineTotalPaise,
    })),
    shippingAddress: addrRow
      ? {
          fullName: addrRow.fullName,
          line1: addrRow.line1,
          line2: addrRow.line2,
          city: addrRow.city,
          district: addrRow.district,
          stateName: addrRow.stateName,
          pincode: addrRow.pincode,
        }
      : null,
    trackingId,
    courierName,
    trackingUrl,
    estimatedDeliveryDate,
    siteUrl,
    storeProfile: {
      businessName: storeProfile.businessName,
      websiteUrl: storeProfile.websiteUrl,
      supportEmail: storeProfile.supportEmail,
      supportPhone: storeProfile.supportPhone,
      businessAddress: storeProfile.businessAddress,
    },
  };

  return { recipient: parsedEmail.data, customerName, payload };
}

type NotificationRow = typeof notifications.$inferSelect;

async function deliverClaimedNotification(
  row: Pick<NotificationRow, "id" | "recipient" | "templateName" | "payloadJson" | "attempts" | "status">,
  db: FazccoDb,
  now: Date,
): Promise<{ sent: boolean; reason: string }> {
  if (!isOrderEmailConfigured()) {
    await db
      .update(notifications)
      .set({
        lastError: "Email delivery not configured",
        updatedAt: now,
      })
      .where(and(eq(notifications.id, row.id), eq(notifications.status, "pending")));
    return { sent: false, reason: "not_configured" };
  }

  const leaseUntil = new Date(now.getTime() + CLAIM_LEASE_MS);
  const [claim] = await db
    .update(notifications)
    .set({
      attempts: sql`${notifications.attempts} + 1`,
      nextAttemptAt: leaseUntil,
      updatedAt: now,
    })
    .where(
      and(
        eq(notifications.id, row.id),
        inArray(notifications.status, ["pending", "failed"]),
        lte(notifications.nextAttemptAt, now),
        eq(notifications.attempts, row.attempts),
      ),
    );

  if (claim.affectedRows !== 1) {
    return { sent: false, reason: "claimed_concurrently" };
  }

  const nextAttempts = row.attempts + 1;
  let payload: OrderEmailPayload;
  try {
    payload = JSON.parse(row.payloadJson) as OrderEmailPayload;
  } catch {
    await db
      .update(notifications)
      .set({
        status: "failed",
        lastError: "Invalid notification payload JSON",
        nextAttemptAt: new Date(now.getTime() + computeBackoffMs(nextAttempts)),
        updatedAt: now,
      })
      .where(eq(notifications.id, row.id));
    return { sent: false, reason: "invalid_payload" };
  }

  const templateName = row.templateName as OrderEmailTemplateName;
  const rendered = renderOrderStatusEmail(templateName, payload);

  const result = await sendBrevoEmail({
    to: { email: row.recipient, name: payload.customerName },
    subject: rendered.subject,
    htmlContent: rendered.htmlContent,
    textContent: rendered.textContent,
    tags: ["order-status", templateName],
  });

  const finishedAt = new Date();
  if (result.ok) {
    await db
      .update(notifications)
      .set({
        status: "sent",
        sentAt: finishedAt,
        providerRef: result.messageId,
        lastError: null,
        updatedAt: finishedAt,
      })
      .where(eq(notifications.id, row.id));
    return { sent: true, reason: "sent" };
  }

  const nextAttemptAt = new Date(finishedAt.getTime() + computeBackoffMs(nextAttempts));
  await db
    .update(notifications)
    .set({
      status: "failed",
      lastError: result.message.slice(0, 500),
      nextAttemptAt,
      updatedAt: finishedAt,
    })
    .where(eq(notifications.id, row.id));

  console.error("[order-email] Brevo delivery failed", {
    orderNumber: payload.orderNumber,
    templateName,
    errorCode: result.errorCode,
    status: result.status,
    attempts: nextAttempts,
  });

  return { sent: false, reason: "brevo_failed" };
}

/**
 * Safely enqueues and attempts immediate delivery of an order status email.
 * Never throws: email failures, missing recipients, or outbox errors must never
 * block or roll back an order creation or status transition.
 */
export async function notifyOrderStatusTransitionSafe(
  input: NotifyOrderStatusInput,
  db: FazccoDb = getDb(),
): Promise<NotifyOrderStatusResult> {
  try {
    const templateName = getOrderEmailTemplate(input.toStatus);
    if (!templateName) {
      return { enqueued: false, sent: false, reason: "status_not_notifiable" };
    }

    if (input.fromStatus && input.fromStatus === input.toStatus) {
      return { enqueued: false, sent: false, reason: "duplicate_status" };
    }

    const context = await loadOrderEmailContext(input.orderNumber, input, db);
    if ("skipReason" in context) {
      return { enqueued: false, sent: false, reason: context.skipReason };
    }

    const now = new Date();
    const eventKey = buildOrderEmailEventKey(context.payload.orderNumber, input.toStatus);
    const payloadJson = JSON.stringify(context.payload);

    let notificationId: number;
    try {
      const inserted = await db
        .insert(notifications)
        .values({
          publicId: ulid(now.getTime()),
          channel: "email",
          eventKey,
          recipient: context.recipient,
          templateName,
          payloadJson,
          status: "pending",
          attempts: 0,
          nextAttemptAt: now,
        })
        .$returningId();
      notificationId = inserted[0]!.id;
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return { enqueued: false, sent: false, reason: "already_enqueued" };
      }
      throw err;
    }

    const delivery = await deliverClaimedNotification(
      {
        id: notificationId,
        recipient: context.recipient,
        templateName,
        payloadJson,
        attempts: 0,
        status: "pending",
      },
      db,
      now,
    );

    return { enqueued: true, sent: delivery.sent, reason: delivery.reason };
  } catch (err) {
    console.error("[order-email] Unexpected error dispatching order status notification", {
      orderNumber: input.orderNumber,
      toStatus: input.toStatus,
      errorName: err instanceof Error ? err.name : "unknown",
    });
    return { enqueued: false, sent: false, reason: "internal_error" };
  }
}

/**
 * Retries pending/failed order email notifications from the durable `notifications` outbox.
 * Safe for concurrent cron invocations via atomic conditional row claims.
 */
export async function processPendingOrderNotifications(
  db: FazccoDb = getDb(),
  opts: { limit?: number; now?: Date } = {},
): Promise<{ scanned: number; sent: number; failed: number; skipped: number }> {
  const now = opts.now ?? new Date();
  const limit = Math.max(1, Math.min(100, opts.limit ?? 20));

  const rows = await db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.channel, "email"),
        inArray(notifications.status, ["pending", "failed"]),
        lt(notifications.attempts, MAX_NOTIFICATION_ATTEMPTS),
        lte(notifications.nextAttemptAt, now),
      ),
    )
    .orderBy(asc(notifications.nextAttemptAt), asc(notifications.id))
    .limit(limit);

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    const res = await deliverClaimedNotification(row, db, now);
    if (res.sent) {
      sent++;
    } else if (res.reason === "claimed_concurrently" || res.reason === "not_configured") {
      skipped++;
    } else {
      failed++;
    }
  }

  return { scanned: rows.length, sent, failed, skipped };
}
