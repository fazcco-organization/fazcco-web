import "server-only";
import { and, asc, desc, eq, gte, inArray, like, lte, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLog, recordAdminAuditLogInTx } from "@/features/admin/audit";
import { releaseCouponUsageInTx } from "@/features/coupons/service";
import { commitOrderReservationsInTx, releaseOrderReservationsInTx, restockCommittedOrderReservationsInTx } from "@/features/inventory/service";
import { notifyOrderStatusTransitionSafe } from "@/features/notifications/order-emails";
import { applyVerifiedRefundOutcome, reconcileOrderPaymentAndRefunds } from "@/features/payments/service";
import { classifyDbError, getDb, withTransaction, type FazccoDb } from "@/lib/db";
import {
  adminUsers,
  auditLogs,
  inventory,
  inventoryMovements,
  inventoryReservations,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  paymentEvents,
  paymentRefunds,
  payments,
  productVariants,
  users,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, InsufficientStockError, NotFoundError } from "@/lib/errors";
import {
  createRazorpayRefund,
  fetchRazorpayPaymentRefunds,
  fetchRazorpayRefund,
  RazorpayRefundRejectedError,
  RazorpayUncertainError,
} from "@/lib/razorpay";
import { ulid } from "@/lib/ulid";
import { loadOrderItemPreviews, type OrderPreviewItemDto } from "./order-preview";
import { assertOrderStatusTransition, ORDER_STATUS_TRANSITIONS } from "./status-machine";

export type AdminOrderSort = "created_desc" | "created_asc" | "total_desc" | "total_asc";

export type AdminOrderListQuery = {
  q?: string;
  status?: "all" | OrderStatus;
  paymentStatus?: "all" | PaymentStatus;
  dateFrom?: string;
  dateTo?: string;
  sort?: AdminOrderSort;
  page?: number;
  pageSize?: number;
};

export type AdminOrderSummaryDto = {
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
  customerType: "registered" | "guest";
  customerName: string;
  customerEmail: string;
  reservationExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  previewItem?: OrderPreviewItemDto | null;
  lineCount?: number;
  totalQuantity?: number;
  allowedNextStatuses?: OrderStatus[];
  hasTracking?: boolean;
};

export type AdminOrderListResult = {
  items: AdminOrderSummaryDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type AdminOrderDetailDto = AdminOrderSummaryDto & {
  customerNotes: string | null;
  courierName: string | null;
  trackingId: string | null;
  trackingUrl: string | null;
  estimatedDeliveryDate: string | null;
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
  payments: {
    publicId: string;
    provider: string;
    providerOrderId: string | null;
    providerPaymentId: string | null;
    amountPaise: number;
    currency: string;
    status: string;
    failureReason: string | null;
    createdAt: Date;
  }[];
  reservations: {
    publicId: string;
    variantPublicId: string | null;
    sku: string | null;
    variantLabel: string | null;
    quantity: number;
    status: "active" | "committed" | "released" | "expired";
    expiresAt: Date;
    releasedAt: Date | null;
    createdAt: Date;
  }[];
  statusHistory: {
    id: number;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    note: string | null;
    actorType: "system" | "customer" | "admin" | "webhook";
    actorId: string | null;
    actorAdminName: string | null;
    createdAt: Date;
  }[];
  allowedNextStatuses: OrderStatus[];
  refunds?: {
    publicId: string;
    providerRefundId: string | null;
    amountPaise: number;
    currency: string;
    reason: string | null;
    status: "pending" | "uncertain" | "processed" | "failed";
    failureReason: string | null;
    createdAt: Date;
    updatedAt: Date;
  }[];
  paymentEvents?: {
    providerEventId: string;
    eventType: string;
    status: "received" | "processing" | "processed" | "failed";
    attempts: number;
    lastError: string | null;
    processedAt: Date | null;
    createdAt: Date;
  }[];
  investigationLogs?: {
    action: string;
    actorId: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: Date;
  }[];
  itemAvailability?: Record<
    string,
    {
      sku: string;
      onHand: number;
      reserved: number;
      available: number;
    }
  >;
};

export type AdminOrderActor = {
  adminId: number;
  adminPublicId: string;
  ip?: string | null;
};

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

function normalizeOrderNumber(orderNumber: string): string {
  return orderNumber.trim().toUpperCase();
}

/**
 * Returns the Phase 3.4 allowed next statuses for an order:
 * - Excludes `refunded` (deferred to Phase 4)
 * - Allows `pending_payment` -> `confirmed` only when `paymentStatus === "paid"`
 */
export function getAllowedAdminOrderTransitions(order: { status: OrderStatus; paymentStatus: PaymentStatus }): OrderStatus[] {
  return ORDER_STATUS_TRANSITIONS[order.status].filter((target) => {
    if (target === "refunded") return false;
    if (order.status === "pending_payment" && target === "confirmed" && order.paymentStatus !== "paid") {
      return false;
    }
    return true;
  });
}

/**
 * Enforces the Phase 3.4 order status transition rules on top of `ORDER_STATUS_TRANSITIONS`.
 */
export function assertPhase34AdminTransition(
  order: { status: OrderStatus; paymentStatus: PaymentStatus },
  toStatus: OrderStatus,
): void {
  assertOrderStatusTransition(order.status, toStatus);
  if (toStatus === "refunded") {
    throw new ConflictError("Refund transitions are deferred until payment gateway integration.");
  }
  if (order.status === "pending_payment" && toStatus === "confirmed" && order.paymentStatus !== "paid") {
    throw new ConflictError("Order cannot be confirmed until payment is marked paid.");
  }
}

export async function listAdminOrders(
  opts: AdminOrderListQuery = {},
  db: FazccoDb = getDb(),
): Promise<AdminOrderListResult> {
  try {
    const pageSize = Math.max(1, Math.min(100, opts.pageSize ?? 25));
    const page = Math.max(1, opts.page ?? 1);
    const offset = (page - 1) * pageSize;

    const conditions: SQL[] = [];
    if (opts.q?.trim()) {
      const pattern = `%${escapeLike(opts.q.trim())}%`;
      const qCond = or(
        like(orders.orderNumber, pattern),
        like(orders.guestEmail, pattern),
        like(users.email, pattern),
        like(users.name, pattern),
        like(orderAddresses.fullName, pattern),
      );
      if (qCond) conditions.push(qCond);
    }

    if (opts.status && opts.status !== "all") {
      conditions.push(eq(orders.status, opts.status));
    }
    if (opts.paymentStatus && opts.paymentStatus !== "all") {
      conditions.push(eq(orders.paymentStatus, opts.paymentStatus));
    }
    if (opts.dateFrom) {
      conditions.push(gte(orders.createdAt, new Date(`${opts.dateFrom}T00:00:00.000Z`)));
    }
    if (opts.dateTo) {
      conditions.push(lte(orders.createdAt, new Date(`${opts.dateTo}T23:59:59.999Z`)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const orderByClauses =
      opts.sort === "created_asc"
        ? [asc(orders.createdAt), asc(orders.id)]
        : opts.sort === "total_desc"
          ? [desc(orders.totalPaise), desc(orders.id)]
          : opts.sort === "total_asc"
            ? [asc(orders.totalPaise), desc(orders.id)]
            : [desc(orders.createdAt), desc(orders.id)];

    const [countRows, rows] = await Promise.all([
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(orders)
        .leftJoin(users, eq(orders.userId, users.id))
        .leftJoin(orderAddresses, and(eq(orderAddresses.orderId, orders.id), eq(orderAddresses.kind, "shipping")))
        .where(whereClause),
      db
        .select({
          id: orders.id,
          publicId: orders.publicId,
          orderNumber: orders.orderNumber,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          currency: orders.currency,
          subtotalPaise: orders.subtotalPaise,
          discountPaise: orders.discountPaise,
          shippingPaise: orders.shippingPaise,
          taxPaise: orders.taxPaise,
          totalPaise: orders.totalPaise,
          couponCode: orders.couponCodeSnapshot,
          courierName: orders.courierName,
          trackingId: orders.trackingId,
          userId: orders.userId,
          guestEmail: orders.guestEmail,
          userEmail: users.email,
          userName: users.name,
          shippingName: orderAddresses.fullName,
          reservationExpiresAt: orders.reservationExpiresAt,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .leftJoin(users, eq(orders.userId, users.id))
        .leftJoin(orderAddresses, and(eq(orderAddresses.orderId, orders.id), eq(orderAddresses.kind, "shipping")))
        .where(whereClause)
        .orderBy(...orderByClauses)
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const orderIds = rows.map((r) => r.id).filter((id): id is number => typeof id === "number");
    const previews = await loadOrderItemPreviews(orderIds, db);

    const items: AdminOrderSummaryDto[] = rows.map((row) => {
      const preview = typeof row.id === "number" ? previews.get(row.id) : undefined;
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
        couponCode: row.couponCode,
        customerType: row.userId !== null ? "registered" : "guest",
        customerName: row.userName ?? row.shippingName ?? "Guest",
        customerEmail: row.userEmail ?? row.guestEmail,
        reservationExpiresAt: row.reservationExpiresAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        previewItem: preview?.previewItem ?? null,
        lineCount: preview?.lineCount ?? 0,
        totalQuantity: preview?.totalQuantity ?? 0,
        allowedNextStatuses: getAllowedAdminOrderTransitions({
          status: row.status,
          paymentStatus: row.paymentStatus,
        }),
        hasTracking: Boolean(row.courierName?.trim() && row.trackingId?.trim()),
      };
    });

    return { items, total, page, pageSize, totalPages };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}


export async function getAdminOrderDetail(orderNumber: string, db: FazccoDb = getDb()): Promise<AdminOrderDetailDto> {
  try {
    const normalized = normalizeOrderNumber(orderNumber);

    const orderRows = await db
      .select({
        id: orders.id,
        publicId: orders.publicId,
        orderNumber: orders.orderNumber,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        currency: orders.currency,
        subtotalPaise: orders.subtotalPaise,
        discountPaise: orders.discountPaise,
        shippingPaise: orders.shippingPaise,
        taxPaise: orders.taxPaise,
        totalPaise: orders.totalPaise,
        couponCode: orders.couponCodeSnapshot,
        customerNotes: orders.customerNotes,
        courierName: orders.courierName,
        trackingId: orders.trackingId,
        trackingUrl: orders.trackingUrl,
        estimatedDeliveryDate: orders.estimatedDeliveryDate,
        userId: orders.userId,
        guestEmail: orders.guestEmail,
        userEmail: users.email,
        userName: users.name,
        reservationExpiresAt: orders.reservationExpiresAt,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
      })
      .from(orders)
      .leftJoin(users, eq(orders.userId, users.id))
      .where(eq(orders.orderNumber, normalized))
      .limit(1);

    const orderRow = orderRows[0];
    if (!orderRow) {
      throw new NotFoundError("Order not found.");
    }

    const [itemRows, addrRows, paymentRows, reservationRows, historyRows, refundRows, eventRows, auditRows] =
      await Promise.all([
        db.select().from(orderItems).where(eq(orderItems.orderId, orderRow.id)),
        db
          .select()
          .from(orderAddresses)
          .where(and(eq(orderAddresses.orderId, orderRow.id), eq(orderAddresses.kind, "shipping")))
          .limit(1),
        db
          .select({
            publicId: payments.publicId,
            provider: payments.provider,
            providerOrderId: payments.providerOrderId,
            providerPaymentId: payments.providerPaymentId,
            amountPaise: payments.amountPaise,
            currency: payments.currency,
            status: payments.status,
            failureReason: payments.failureReason,
            createdAt: payments.createdAt,
          })
          .from(payments)
          .where(eq(payments.orderId, orderRow.id))
          .orderBy(desc(payments.createdAt), desc(payments.id)),
        db
          .select({
            publicId: inventoryReservations.publicId,
            variantPublicId: productVariants.publicId,
            sku: productVariants.sku,
            variantLabel: productVariants.label,
            quantity: inventoryReservations.quantity,
            status: inventoryReservations.status,
            expiresAt: inventoryReservations.expiresAt,
            releasedAt: inventoryReservations.releasedAt,
            createdAt: inventoryReservations.createdAt,
          })
          .from(inventoryReservations)
          .leftJoin(productVariants, eq(inventoryReservations.variantId, productVariants.id))
          .where(eq(inventoryReservations.orderId, orderRow.id))
          .orderBy(asc(inventoryReservations.variantId), asc(inventoryReservations.id)),
        db
          .select()
          .from(orderStatusHistory)
          .where(eq(orderStatusHistory.orderId, orderRow.id))
          .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
        db
          .select({
            publicId: paymentRefunds.publicId,
            providerRefundId: paymentRefunds.providerRefundId,
            amountPaise: paymentRefunds.amountPaise,
            currency: paymentRefunds.currency,
            reason: paymentRefunds.reason,
            status: paymentRefunds.status,
            failureReason: paymentRefunds.failureReason,
            createdAt: paymentRefunds.createdAt,
            updatedAt: paymentRefunds.updatedAt,
          })
          .from(paymentRefunds)
          .where(eq(paymentRefunds.orderId, orderRow.id))
          .orderBy(desc(paymentRefunds.createdAt), desc(paymentRefunds.id)),
        db
          .select({
            providerEventId: paymentEvents.providerEventId,
            eventType: paymentEvents.eventType,
            status: paymentEvents.status,
            attempts: paymentEvents.attempts,
            lastError: paymentEvents.lastError,
            processedAt: paymentEvents.processedAt,
            createdAt: paymentEvents.createdAt,
          })
          .from(paymentEvents)
          .where(eq(paymentEvents.orderId, orderRow.id))
          .orderBy(desc(paymentEvents.createdAt), desc(paymentEvents.id)),
        db
          .select({
            action: auditLogs.action,
            actorId: auditLogs.actorId,
            metadataJson: auditLogs.metadataJson,
            createdAt: auditLogs.createdAt,
          })
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.entityType, "order"),
              eq(auditLogs.entityId, orderRow.publicId),
              inArray(auditLogs.action, [
                "payment.mismatch_detected",
                "order.late_payment_recovered",
                "order.refund_initiated",
                "order.refund_uncertain",
                "order.refund_processed",
                "order.payment_reconciled",
              ]),
            ),
          )
          .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)),
      ]);

    const variantIds = Array.from(
      new Set(itemRows.map((i) => i.variantId).filter((v): v is number => v !== null)),
    );
    const itemAvailability: Record<string, { sku: string; onHand: number; reserved: number; available: number }> = {};
    if (variantIds.length > 0) {
      const invRows = await db
        .select({
          variantId: inventory.variantId,
          sku: productVariants.sku,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
        })
        .from(inventory)
        .innerJoin(productVariants, eq(inventory.variantId, productVariants.id))
        .where(inArray(inventory.variantId, variantIds));

      for (const row of invRows) {
        itemAvailability[row.sku] = {
          sku: row.sku,
          onHand: row.onHand,
          reserved: row.reserved,
          available: Math.max(0, row.onHand - row.reserved),
        };
      }
    }

    const adminActorIds = Array.from(
      new Set(
        historyRows
          .filter((h) => h.actorType === "admin" && Boolean(h.actorId))
          .map((h) => h.actorId as string),
      ),
    );

    const adminNameByPublicId = new Map<string, string>();
    if (adminActorIds.length > 0) {
      const adminRows = await db
        .select({ publicId: adminUsers.publicId, name: adminUsers.name })
        .from(adminUsers)
        .where(inArray(adminUsers.publicId, adminActorIds));
      for (const a of adminRows) {
        adminNameByPublicId.set(a.publicId, a.name);
      }
    }

    const addr = addrRows[0] ?? null;

    return {
      publicId: orderRow.publicId,
      orderNumber: orderRow.orderNumber,
      status: orderRow.status,
      paymentStatus: orderRow.paymentStatus,
      currency: orderRow.currency,
      subtotalPaise: orderRow.subtotalPaise,
      discountPaise: orderRow.discountPaise,
      shippingPaise: orderRow.shippingPaise,
      taxPaise: orderRow.taxPaise,
      totalPaise: orderRow.totalPaise,
      couponCode: orderRow.couponCode,
      customerNotes: orderRow.customerNotes,
      courierName: orderRow.courierName ?? null,
      trackingId: orderRow.trackingId ?? null,
      trackingUrl: orderRow.trackingUrl ?? null,
      estimatedDeliveryDate: orderRow.estimatedDeliveryDate ?? null,
      customerType: orderRow.userId !== null ? "registered" : "guest",
      customerName: orderRow.userName ?? addr?.fullName ?? "Guest",
      customerEmail: orderRow.userEmail ?? orderRow.guestEmail,
      reservationExpiresAt: orderRow.reservationExpiresAt,
      createdAt: orderRow.createdAt,
      updatedAt: orderRow.updatedAt,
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
      payments: paymentRows,
      reservations: reservationRows,
      statusHistory: historyRows.map((h) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        note: h.note,
        actorType: h.actorType,
        actorId: h.actorId,
        actorAdminName: h.actorType === "admin" && h.actorId ? (adminNameByPublicId.get(h.actorId) ?? null) : null,
        createdAt: h.createdAt,
      })),
      allowedNextStatuses: getAllowedAdminOrderTransitions({
        status: orderRow.status,
        paymentStatus: orderRow.paymentStatus,
      }),
      refunds: refundRows,
      paymentEvents: eventRows,
      investigationLogs: auditRows.map((a) => {
        let parsed: Record<string, unknown> | null = null;
        if (a.metadataJson) {
          try {
            parsed = JSON.parse(a.metadataJson) as Record<string, unknown>;
          } catch {
            parsed = null;
          }
        }
        return {
          action: a.action,
          actorId: a.actorId,
          metadata: parsed,
          createdAt: a.createdAt,
        };
      }),
      itemAvailability,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Order details are temporarily unavailable.");
    }
    throw err;
  }
}

export async function updateAdminOrderTracking(
  orderNumber: string,
  input: {
    courierName: string;
    trackingId: string;
    trackingUrl?: string | null;
    estimatedDeliveryDate?: string | null;
  },
  actor: AdminOrderActor,
  db: FazccoDb = getDb(),
): Promise<AdminOrderDetailDto> {
  try {
    const normalized = normalizeOrderNumber(orderNumber);
    const courierName = input.courierName.trim();
    const trackingId = input.trackingId.trim();
    const trackingUrl = input.trackingUrl?.trim() || null;
    const estimatedDeliveryDate = input.estimatedDeliveryDate?.trim() || null;

    await withTransaction(async (tx) => {
      const now = new Date();
      const orderQuery = tx
        .select({
          id: orders.id,
          publicId: orders.publicId,
          orderNumber: orders.orderNumber,
        })
        .from(orders)
        .where(eq(orders.orderNumber, normalized))
        .limit(1);
      const orderRows = await (typeof orderQuery.for === "function" ? orderQuery.for("update") : orderQuery);

      const order = orderRows[0];
      if (!order) {
        throw new NotFoundError("Order not found.");
      }

      const [upd] = await tx
        .update(orders)
        .set({
          courierName,
          trackingId,
          trackingUrl,
          estimatedDeliveryDate,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));

      if (upd.affectedRows !== 1) {
        throw new ConflictError("Order could not be updated.");
      }

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "order.tracking_updated",
        entityType: "order",
        entityId: order.publicId,
        metadata: {
          orderNumber: order.orderNumber,
          courierName,
          trackingId,
          hasTrackingUrl: Boolean(trackingUrl),
          estimatedDeliveryDate,
        },
        ip: actor.ip,
      });
    }, db);

    return await getAdminOrderDetail(normalized, db);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}

/**
 * Transitions an order's status inside a single transaction with:
 * - Authoritative re-read of `orders` inside `tx`
 * - Phase 3.4 transition & paymentStatus === 'paid' validation
 * - Atomic reservation commit (`pending_payment` -> `confirmed`) or pre-commit release (`pending_payment` -> `cancelled`)
 * - Conditional `orders` UPDATE checking `affectedRows === 1`
 * - Atomic `order_status_history` + `audit_logs` insertion
 */
export async function transitionAdminOrderStatus(
  orderNumber: string,
  input: { toStatus: OrderStatus; note?: string },
  actor: AdminOrderActor,
  db: FazccoDb = getDb(),
): Promise<AdminOrderDetailDto> {
  try {
    const normalized = normalizeOrderNumber(orderNumber);
    const trimmedNote = input.note?.trim() || null;
    let previousStatus: OrderStatus | null = null;

    await withTransaction(async (tx) => {
      const now = new Date();

      const orderQuery = tx
        .select({
          id: orders.id,
          publicId: orders.publicId,
          orderNumber: orders.orderNumber,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          courierName: orders.courierName,
          trackingId: orders.trackingId,
        })
        .from(orders)
        .where(eq(orders.orderNumber, normalized))
        .limit(1);
      const orderRows = await (typeof orderQuery.for === "function" ? orderQuery.for("update") : orderQuery);

      const order = orderRows[0];
      if (!order) {
        throw new NotFoundError("Order not found.");
      }

      assertPhase34AdminTransition(order, input.toStatus);
      if (input.toStatus === "shipped" && (!order.trackingId?.trim() || !order.courierName?.trim())) {
        throw new ConflictError("Courier name and tracking ID must be saved before marking an order as shipped.");
      }
      previousStatus = order.status;

      if (order.status === "pending_payment" && input.toStatus === "confirmed") {
        const items = await tx
          .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));

        await commitOrderReservationsInTx(tx, {
          orderId: order.id,
          expectedItems: items,
          actorAdminId: actor.adminId,
          now,
        });
      } else if (order.status === "pending_payment" && input.toStatus === "cancelled") {
        await releaseOrderReservationsInTx(
          tx,
          order.id,
          "released",
          trimmedNote ?? "Order cancelled by admin prior to confirmation",
        );
      } else if (order.status !== "pending_payment" && input.toStatus === "cancelled" && order.paymentStatus === "pending") {
        const codPayments = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.orderId, order.id), eq(payments.provider, "cod")))
          .limit(1);
        if (codPayments[0]) {
          await restockCommittedOrderReservationsInTx(
            tx,
            order.id,
            trimmedNote ?? "COD order cancelled by admin; committed stock restored",
            actor.adminId,
          );
          await releaseCouponUsageInTx(tx, order.id);
        }
      } else if (
        ["confirmed", "processing", "packed"].includes(order.status) &&
        input.toStatus === "cancelled" &&
        order.paymentStatus === "paid"
      ) {
        await restockCommittedOrderReservationsInTx(
          tx,
          order.id,
          trimmedNote ?? "Paid order cancelled by admin prior to shipment; committed stock restored",
          actor.adminId,
        );
        await releaseCouponUsageInTx(tx, order.id, { allowPaid: true });
      }

      const updateWhere =
        order.status === "pending_payment" && input.toStatus === "confirmed"
          ? and(
              eq(orders.id, order.id),
              eq(orders.status, "pending_payment"),
              eq(orders.paymentStatus, "paid"),
            )
          : and(eq(orders.id, order.id), eq(orders.status, order.status));

      const [upd] = await tx
        .update(orders)
        .set({ status: input.toStatus, updatedAt: now })
        .where(updateWhere);

      if (upd.affectedRows !== 1) {
        throw new ConflictError("Order status or payment status changed concurrently. Refresh and try again.");
      }

      if (order.status === "pending_payment" && input.toStatus === "cancelled" && order.paymentStatus !== "paid") {
        await releaseCouponUsageInTx(tx, order.id);
      }

      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromStatus: order.status,
        toStatus: input.toStatus,
        note: trimmedNote,
        actorType: "admin",
        actorId: actor.adminPublicId,
      });

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "order.status_updated",
        entityType: "order",
        entityId: order.publicId,
        metadata: {
          orderNumber: order.orderNumber,
          fromStatus: order.status,
          toStatus: input.toStatus,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
        ip: actor.ip,
      });
    }, db);

    const detail = await getAdminOrderDetail(normalized, db);
    await notifyOrderStatusTransitionSafe(
      {
        orderNumber: detail.orderNumber,
        toStatus: input.toStatus,
        fromStatus: previousStatus,
      },
      db,
    );
    return detail;
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}

/**
 * Fulfills a `payment_review` order when live inventory is available.
 * Acquires `FOR UPDATE` row locks on `orders` and `payment_refunds` to guarantee
 * mutual exclusion with concurrent refund requests and idempotency on retries.
 */
export async function recoverLatePaidOrderWithStock(
  orderNumber: string,
  input: { note?: string },
  actor: AdminOrderActor,
  db: FazccoDb = getDb(),
): Promise<AdminOrderDetailDto> {
  const normalized = normalizeOrderNumber(orderNumber);
  const trimmedNote = input.note?.trim() || null;

  try {
    let transitionedToConfirmed = false;
    await withTransaction(async (tx) => {
      const now = new Date();
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.orderNumber, normalized))
        .limit(1)
        .for("update");
      const order = orderRows[0];
      if (!order) {
        throw new NotFoundError("Order not found.");
      }

      if (order.status === "confirmed" && order.paymentStatus === "paid") {
        // Idempotent replay: already recovered
        return;
      }

      if (order.status !== "payment_review" || order.paymentStatus !== "paid") {
        throw new ConflictError(`Order cannot be recovered for fulfillment from status "${order.status}".`);
      }

      const capturedPayments = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.orderId, order.id), eq(payments.status, "captured")))
        .limit(1);
      const captured = capturedPayments[0];
      if (!captured || !captured.providerPaymentId || captured.amountPaise !== order.totalPaise) {
        throw new ConflictError("Order does not have a verified captured payment matching order total.");
      }

      const blockingRefunds = await tx
        .select({ id: paymentRefunds.id, status: paymentRefunds.status })
        .from(paymentRefunds)
        .where(
          and(eq(paymentRefunds.orderId, order.id), inArray(paymentRefunds.status, ["pending", "uncertain", "processed"])),
        )
        .limit(1)
        .for("update");
      if (blockingRefunds.length > 0) {
        throw new ConflictError(
          `Cannot fulfill order while a refund is ${blockingRefunds[0]!.status}. Reconcile or resolve the refund first.`,
        );
      }

      const items = await tx
        .select({
          variantId: orderItems.variantId,
          quantity: orderItems.quantity,
          name: orderItems.productNameSnapshot,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      if (items.length === 0) {
        throw new ConflictError("Order has no items to fulfill.");
      }

      const qtyByVariant = new Map<number, { quantity: number; name: string }>();
      for (const item of items) {
        if (!item.variantId || item.quantity <= 0) {
          throw new ConflictError("Order contains an invalid item variant reference.");
        }
        const prev = qtyByVariant.get(item.variantId);
        qtyByVariant.set(item.variantId, {
          quantity: (prev?.quantity ?? 0) + item.quantity,
          name: item.name,
        });
      }

      const sortedEntries = [...qtyByVariant.entries()].sort(([a], [b]) => a - b);
      for (const [variantId, info] of sortedEntries) {
        const [invUpd] = await tx
          .update(inventory)
          .set({
            onHand: sql`CAST(${inventory.onHand} AS SIGNED) - ${info.quantity}`,
            updatedAt: now,
          })
          .where(
            and(
              eq(inventory.variantId, variantId),
              sql`CAST(${inventory.onHand} AS SIGNED) - CAST(${inventory.reserved} AS SIGNED) >= ${info.quantity}`,
            ),
          );

        if (invUpd.affectedRows !== 1) {
          throw new InsufficientStockError(`Insufficient available stock to fulfill "${info.name}".`, {
            variantId,
          });
        }

        await tx.insert(inventoryMovements).values({
          variantId,
          delta: -info.quantity,
          reason: "order_committed",
          referenceType: "order",
          referenceId: String(order.id),
          note: `Late-paid order ${order.orderNumber} recovered and fulfilled by admin`,
          actorAdminId: actor.adminId,
        });
      }

      const [ordUpd] = await tx
        .update(orders)
        .set({ status: "confirmed", updatedAt: now })
        .where(and(eq(orders.id, order.id), eq(orders.status, "payment_review"), eq(orders.paymentStatus, "paid")));

      if (ordUpd.affectedRows !== 1) {
        throw new ConflictError("Order state changed concurrently.");
      }

      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromStatus: "payment_review",
        toStatus: "confirmed",
        note: trimmedNote ?? "Late-paid order fulfilled with available stock",
        actorType: "admin",
        actorId: actor.adminPublicId,
      });

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "order.late_payment_recovered",
        entityType: "order",
        entityId: order.publicId,
        metadata: {
          orderNumber: order.orderNumber,
          providerPaymentId: captured.providerPaymentId,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
        ip: actor.ip,
      });
      transitionedToConfirmed = true;
    }, db);

    const detail = await getAdminOrderDetail(normalized, db);
    if (transitionedToConfirmed) {
      await notifyOrderStatusTransitionSafe(
        {
          orderNumber: detail.orderNumber,
          toStatus: "confirmed",
          fromStatus: "payment_review",
        },
        db,
      );
    }
    return detail;
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}

/**
 * Initiates or retries an idempotent full Razorpay refund using `X-Refund-Idempotency`.
 * Enforces `FOR UPDATE` mutual exclusion with fulfillment, full-refund-only amounts,
 * and never marks an order refunded until Razorpay confirms `status === 'processed'`.
 */
const REFUND_LEASE_MS = 2 * 60_000;

export async function initiateAdminOrderRefund(
  orderNumber: string,
  input: { reason: string; expectedStatus?: OrderStatus },
  actor: AdminOrderActor,
  db: FazccoDb = getDb(),
): Promise<{ order: AdminOrderDetailDto; refundStatus: "pending" | "uncertain" | "processed" }> {
  const normalized = normalizeOrderNumber(orderNumber);
  const reason = input.reason.trim();

  try {
    // Pre-flight transaction: acquire row locks, validate captured payment, and persist idempotency record
    const prepared = await withTransaction(async (tx) => {
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.orderNumber, normalized))
        .limit(1)
        .for("update");
      const order = orderRows[0];
      if (!order) {
        throw new NotFoundError("Order not found.");
      }

      if (order.paymentStatus === "refunded" || order.status === "refunded") {
        throw new ConflictError("This order has already been refunded.");
      }

      if (order.paymentStatus !== "paid") {
        throw new ConflictError(
          `Refunds can only be initiated for verified paid orders (current payment status: "${order.paymentStatus}").`,
        );
      }

      if (!["payment_review", "confirmed", "processing", "delivered", "cancelled"].includes(order.status)) {
        throw new ConflictError(`Order cannot be refunded from status "${order.status}".`);
      }

      if (input.expectedStatus && order.status !== input.expectedStatus) {
        throw new ConflictError(
          `Order status changed concurrently to "${order.status}". Refresh before issuing a refund.`,
        );
      }

      const paymentRows = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.orderId, order.id), eq(payments.status, "captured")))
        .limit(1)
        .for("update");
      const payment = paymentRows[0];
      if (payment && payment.provider !== "razorpay") {
        throw new ConflictError("Cash on Delivery orders cannot be refunded through Razorpay.");
      }
      if (
        !payment ||
        payment.provider !== "razorpay" ||
        !payment.providerPaymentId ||
        payment.amountPaise !== order.totalPaise ||
        payment.currency !== order.currency
      ) {
        throw new ConflictError("No matching verified captured payment found for this order.");
      }

      const existingRefunds = await tx
        .select()
        .from(paymentRefunds)
        .where(eq(paymentRefunds.orderId, order.id))
        .orderBy(desc(paymentRefunds.id))
        .for("update");

      const processed = existingRefunds.find((r) => r.status === "processed");
      if (processed) {
        throw new ConflictError("A processed refund already exists for this order.");
      }

      const inFlight = existingRefunds.find((r) => r.status === "pending" || r.status === "uncertain");
      if (inFlight) {
        const now = new Date();
        const leaseExpiredAt = new Date(now.getTime() - REFUND_LEASE_MS);
        const isLeaseActive = Boolean(inFlight.lockedAt && inFlight.lockedAt.getTime() > leaseExpiredAt.getTime());

        if (isLeaseActive) {
          return {
            claimed: false as const,
            existingStatus: inFlight.status as "pending" | "uncertain",
            refundRowId: inFlight.id,
            refundPublicId: inFlight.publicId,
            providerPaymentId: payment.providerPaymentId,
            providerRefundId: inFlight.providerRefundId,
            idempotencyKey: inFlight.idempotencyKey,
            payloadJson: inFlight.requestPayloadJson,
            orderPublicId: order.publicId,
            orderNumber: order.orderNumber,
            isUncertain: true,
          };
        }

        // Atomic DB-backed claim for expired pending lease or uncertain attempt
        const [claimUpd] = await tx
          .update(paymentRefunds)
          .set({ lockedAt: now, updatedAt: now })
          .where(
            and(
              eq(paymentRefunds.id, inFlight.id),
              inArray(paymentRefunds.status, ["pending", "uncertain"]),
              or(sql`${paymentRefunds.lockedAt} IS NULL`, lte(paymentRefunds.lockedAt, leaseExpiredAt)),
            ),
          );

        if (claimUpd.affectedRows !== 1) {
          return {
            claimed: false as const,
            existingStatus: inFlight.status as "pending" | "uncertain",
            refundRowId: inFlight.id,
            refundPublicId: inFlight.publicId,
            providerPaymentId: payment.providerPaymentId,
            providerRefundId: inFlight.providerRefundId,
            idempotencyKey: inFlight.idempotencyKey,
            payloadJson: inFlight.requestPayloadJson,
            orderPublicId: order.publicId,
            orderNumber: order.orderNumber,
            isUncertain: true,
          };
        }

        return {
          claimed: true as const,
          claimedAt: now,
          existingStatus: inFlight.status as "pending" | "uncertain",
          refundRowId: inFlight.id,
          refundPublicId: inFlight.publicId,
          providerPaymentId: payment.providerPaymentId,
          providerRefundId: inFlight.providerRefundId,
          idempotencyKey: inFlight.idempotencyKey,
          payloadJson: inFlight.requestPayloadJson,
          orderPublicId: order.publicId,
          orderNumber: order.orderNumber,
          // Always reconcile first if status was uncertain OR if a prior pending lease expired
          isUncertain: true,
        };
      }

      const now = new Date();
      const refundPublicId = ulid(now.getTime());
      const idempotencyKey = `fzc_ref_${refundPublicId}`;
      const payloadJson = JSON.stringify({
        amount: order.totalPaise,
        notes: {
          orderNumber: order.orderNumber,
          refundPublicId,
        },
      });

      const inserted = await tx
        .insert(paymentRefunds)
        .values({
          publicId: refundPublicId,
          orderId: order.id,
          paymentId: payment.id,
          provider: "razorpay",
          providerRefundId: null,
          idempotencyKey,
          requestPayloadJson: payloadJson,
          amountPaise: order.totalPaise,
          currency: order.currency,
          reason,
          status: "pending",
          failureReason: null,
          initiatedByAdminId: actor.adminId,
          lockedAt: now,
        })
        .$returningId();

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "order.refund_initiated",
        entityType: "order",
        entityId: order.publicId,
        metadata: {
          orderNumber: order.orderNumber,
          refundPublicId,
          amountPaise: order.totalPaise,
          reason,
        },
        ip: actor.ip,
      });

      return {
        claimed: true as const,
        claimedAt: now,
        existingStatus: "pending" as const,
        refundRowId: inserted[0]!.id,
        refundPublicId,
        providerPaymentId: payment.providerPaymentId,
        providerRefundId: null,
        idempotencyKey,
        payloadJson,
        orderPublicId: order.publicId,
        orderNumber: order.orderNumber,
        isUncertain: false,
      };
    }, db);

    if (!prepared.claimed) {
      return {
        order: await getAdminOrderDetail(normalized, db),
        refundStatus: prepared.existingStatus,
      };
    }

    try {
      let rzpRefund = prepared.providerRefundId
        ? await fetchRazorpayRefund(prepared.providerRefundId)
        : undefined;

      if (!rzpRefund && prepared.isUncertain) {
        const existingList = await fetchRazorpayPaymentRefunds(prepared.providerPaymentId);
        rzpRefund = existingList.find((r) => r.notes?.refundPublicId === prepared.refundPublicId);
      }

      if (!rzpRefund) {
        rzpRefund = await createRazorpayRefund({
          paymentId: prepared.providerPaymentId,
          idempotencyKey: prepared.idempotencyKey,
          payloadJson: prepared.payloadJson,
        });
      }

      const outcome = await applyVerifiedRefundOutcome(
        {
          refundRowId: prepared.refundRowId,
          providerRefund: rzpRefund,
          actorType: "admin",
          actorId: actor.adminPublicId,
        },
        db,
      );

      if (outcome === "processed") {
        await recordAdminAuditLog(
          {
            adminPublicId: actor.adminPublicId,
            action: "order.refund_processed",
            entityType: "order",
            entityId: prepared.orderPublicId,
            metadata: {
              orderNumber: prepared.orderNumber,
              refundPublicId: prepared.refundPublicId,
              providerRefundId: rzpRefund.id,
            },
            ip: actor.ip,
          },
          db,
        );
      } else if (outcome === "failed") {
        throw new ConflictError("Razorpay marked the refund as failed.");
      }

      return {
        order: await getAdminOrderDetail(normalized, db),
        refundStatus: outcome === "processed" ? "processed" : "pending",
      };
    } catch (err) {
      if (err instanceof RazorpayUncertainError) {
        await db
          .update(paymentRefunds)
          .set({
            status: "uncertain",
            failureReason: err.message.slice(0, 250),
            lockedAt: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(paymentRefunds.id, prepared.refundRowId),
              inArray(paymentRefunds.status, ["pending", "uncertain"]),
              eq(paymentRefunds.lockedAt, prepared.claimedAt),
            ),
          );

        await recordAdminAuditLog(
          {
            adminPublicId: actor.adminPublicId,
            action: "order.refund_uncertain",
            entityType: "order",
            entityId: prepared.orderPublicId,
            metadata: {
              orderNumber: prepared.orderNumber,
              refundPublicId: prepared.refundPublicId,
            },
            ip: actor.ip,
          },
          db,
        );

        return {
          order: await getAdminOrderDetail(normalized, db),
          refundStatus: "uncertain",
        };
      }

      if (err instanceof RazorpayRefundRejectedError) {
        await db
          .update(paymentRefunds)
          .set({
            status: "failed",
            failureReason: err.message.slice(0, 250),
            lockedAt: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(paymentRefunds.id, prepared.refundRowId),
              inArray(paymentRefunds.status, ["pending", "uncertain"]),
              eq(paymentRefunds.lockedAt, prepared.claimedAt),
            ),
          );

        throw new ConflictError(err.message);
      }

      await db
        .update(paymentRefunds)
        .set({ lockedAt: null, updatedAt: new Date() })
        .where(
          and(
            eq(paymentRefunds.id, prepared.refundRowId),
            inArray(paymentRefunds.status, ["pending", "uncertain"]),
            eq(paymentRefunds.lockedAt, prepared.claimedAt),
          ),
        )
        .catch(() => undefined);

      throw err;
    }
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}

/**
 * Runs on-demand payment & refund reconciliation for a single order against Razorpay API.
 */
export async function reconcileAdminOrder(
  orderNumber: string,
  actor: AdminOrderActor,
  db: FazccoDb = getDb(),
): Promise<AdminOrderDetailDto> {
  const normalized = normalizeOrderNumber(orderNumber);

  try {
    const rows = await db
      .select({ id: orders.id, publicId: orders.publicId })
      .from(orders)
      .where(eq(orders.orderNumber, normalized))
      .limit(1);
    const order = rows[0];
    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    const summary = await reconcileOrderPaymentAndRefunds(order.id, db);
    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "order.payment_reconciled",
        entityType: "order",
        entityId: order.publicId,
        metadata: {
          orderNumber: normalized,
          ...summary,
        },
        ip: actor.ip,
      },
      db,
    );

    return await getAdminOrderDetail(normalized, db);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}

/**
 * Explicitly confirms cash collection for a Cash on Delivery (COD) order.
 * - Rejects non-COD orders and orders in `cancelled`, `refunded`, or `pending_payment` status.
 * - Idempotent: if `orders.paymentStatus === "paid"` and the COD `payments` row is already `"captured"`,
 *   returns current order detail without inserting duplicate history or audit rows.
 */
export async function confirmAdminCodCashCollected(
  orderNumber: string,
  input: { note?: string },
  actor: AdminOrderActor,
  db: FazccoDb = getDb(),
): Promise<AdminOrderDetailDto> {
  const normalized = normalizeOrderNumber(orderNumber);
  const trimmedNote = input.note?.trim() || null;

  try {
    await withTransaction(async (tx) => {
      const now = new Date();
      const orderQuery = tx
        .select({
          id: orders.id,
          publicId: orders.publicId,
          orderNumber: orders.orderNumber,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
        })
        .from(orders)
        .where(eq(orders.orderNumber, normalized))
        .limit(1);
      const orderRows = await (typeof orderQuery.for === "function" ? orderQuery.for("update") : orderQuery);
      const order = orderRows[0];
      if (!order) {
        throw new NotFoundError("Order not found.");
      }

      const codPayments = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.orderId, order.id), eq(payments.provider, "cod")))
        .orderBy(desc(payments.id))
        .limit(1);
      const codPayment = codPayments[0];
      if (!codPayment) {
        throw new ConflictError("Only Cash on Delivery orders can be marked as cash collected.");
      }

      if (order.status === "cancelled" || order.status === "refunded" || order.status === "pending_payment") {
        throw new ConflictError(`COD cash collection cannot be confirmed in status "${order.status}".`);
      }

      if (order.paymentStatus === "paid" && codPayment.status === "captured") {
        return;
      }

      if (order.paymentStatus !== "pending") {
        throw new ConflictError(`COD payment cannot be marked paid from payment status "${order.paymentStatus}".`);
      }

      const [orderUpd] = await tx
        .update(orders)
        .set({ paymentStatus: "paid", updatedAt: now })
        .where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "pending")));

      if (orderUpd.affectedRows !== 1) {
        throw new ConflictError("Order payment status changed concurrently. Refresh and try again.");
      }

      const [payUpd] = await tx
        .update(payments)
        .set({
          status: "captured",
          capturedAt: codPayment.capturedAt ?? now,
          updatedAt: now,
        })
        .where(and(eq(payments.id, codPayment.id), inArray(payments.status, ["created", "pending"])));

      if (payUpd.affectedRows !== 1) {
        throw new ConflictError("COD payment record changed concurrently. Refresh and try again.");
      }

      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        note: trimmedNote ?? "COD cash collection confirmed by admin",
        actorType: "admin",
        actorId: actor.adminPublicId,
      });

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "order.cod_cash_collected",
        entityType: "order",
        entityId: order.publicId,
        metadata: {
          orderNumber: order.orderNumber,
          paymentPublicId: codPayment.publicId,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
        ip: actor.ip,
      });
    }, db);

    return await getAdminOrderDetail(normalized, db);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}

export type AdminShippingSlipDto = {
  orderNumber: string;
  createdAt: Date;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: "cod" | "prepaid";
  codAmountPaise: number;
  totalPaise: number;
  customerNotes: string | null;
  shippingAddress: {
    fullName: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    district: string;
    stateCode: string;
    stateName: string;
    pincode: string;
    country: string;
  } | null;
  items: {
    productName: string;
    variantLabel: string;
    quantity: number;
  }[];
};

/**
 * Loads non-sensitive shipping slip data for selected orders using historical
 * order item and shipping address snapshots (never customer profile addresses).
 */
export async function getAdminShippingSlips(
  orderNumbers: string[],
  db: FazccoDb = getDb(),
): Promise<AdminShippingSlipDto[]> {
  try {
    const normalizedNumbers = Array.from(
      new Set(orderNumbers.map((n) => normalizeOrderNumber(n)).filter(Boolean)),
    ).slice(0, 100);

    if (normalizedNumbers.length === 0) return [];

    const orderRows = await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        createdAt: orders.createdAt,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        totalPaise: orders.totalPaise,
        customerNotes: orders.customerNotes,
      })
      .from(orders)
      .where(inArray(orders.orderNumber, normalizedNumbers));

    if (orderRows.length === 0) return [];

    const orderIds = orderRows.map((o) => o.id);
    const [addrRows, itemRows, paymentRows] = await Promise.all([
      db
        .select({
          orderId: orderAddresses.orderId,
          fullName: orderAddresses.fullName,
          phone: orderAddresses.phone,
          line1: orderAddresses.line1,
          line2: orderAddresses.line2,
          city: orderAddresses.city,
          district: orderAddresses.district,
          stateCode: orderAddresses.stateCode,
          stateName: orderAddresses.stateName,
          pincode: orderAddresses.pincode,
        })
        .from(orderAddresses)
        .where(and(inArray(orderAddresses.orderId, orderIds), eq(orderAddresses.kind, "shipping"))),
      db
        .select({
          orderId: orderItems.orderId,
          productName: orderItems.productNameSnapshot,
          variantLabel: orderItems.variantLabelSnapshot,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(inArray(orderItems.orderId, orderIds))
        .orderBy(asc(orderItems.id)),
      db
        .select({
          orderId: payments.orderId,
          provider: payments.provider,
        })
        .from(payments)
        .where(inArray(payments.orderId, orderIds))
        .orderBy(desc(payments.createdAt), desc(payments.id)),
    ]);

    const addrByOrder = new Map<number, (typeof addrRows)[number]>();
    for (const addr of addrRows) {
      if (!addrByOrder.has(addr.orderId)) {
        addrByOrder.set(addr.orderId, addr);
      }
    }

    const itemsByOrder = new Map<number, { productName: string; variantLabel: string; quantity: number }[]>();
    for (const item of itemRows) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push({
        productName: item.productName,
        variantLabel: item.variantLabel,
        quantity: item.quantity,
      });
      itemsByOrder.set(item.orderId, list);
    }

    const isCodByOrder = new Map<number, boolean>();
    for (const pay of paymentRows) {
      if (!isCodByOrder.has(pay.orderId)) {
        isCodByOrder.set(pay.orderId, pay.provider === "cod");
      }
    }

    const orderByNumber = new Map(orderRows.map((o) => [o.orderNumber, o]));
    const slips: AdminShippingSlipDto[] = [];

    for (const num of normalizedNumbers) {
      const row = orderByNumber.get(num);
      if (!row) continue;
      const addr = addrByOrder.get(row.id) ?? null;
      const isCod = isCodByOrder.get(row.id) ?? false;
      const paymentMethod: "cod" | "prepaid" = isCod ? "cod" : "prepaid";
      const codAmountPaise = paymentMethod === "cod" && row.paymentStatus !== "paid" ? row.totalPaise : 0;

      slips.push({
        orderNumber: row.orderNumber,
        createdAt: row.createdAt,
        status: row.status,
        paymentStatus: row.paymentStatus,
        paymentMethod,
        codAmountPaise,
        totalPaise: row.totalPaise,
        customerNotes: row.customerNotes,
        shippingAddress: addr
          ? {
              fullName: addr.fullName,
              phone: addr.phone,
              line1: addr.line1,
              line2: addr.line2,
              city: addr.city,
              district: addr.district,
              stateCode: addr.stateCode,
              stateName: addr.stateName,
              pincode: addr.pincode,
              country: "India",
            }
          : null,
        items: itemsByOrder.get(row.id) ?? [],
      });
    }

    return slips;
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Shipping slips are temporarily unavailable.");
    }
    throw err;
  }
}
