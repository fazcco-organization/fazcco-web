import "server-only";
import { and, asc, desc, eq, gte, inArray, like, lte, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import { releaseCouponUsageInTx } from "@/features/coupons/service";
import { commitOrderReservationsInTx, releaseOrderReservationsInTx } from "@/features/inventory/service";
import { classifyDbError, getDb, withTransaction, type FazccoDb } from "@/lib/db";
import {
  adminUsers,
  inventoryReservations,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  productVariants,
  users,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, NotFoundError } from "@/lib/errors";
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

    const items: AdminOrderSummaryDto[] = rows.map((row) => ({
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
    }));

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

    const [itemRows, addrRows, paymentRows, reservationRows, historyRows] = await Promise.all([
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
    ]);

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
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Order details are temporarily unavailable.");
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

    await withTransaction(async (tx) => {
      const now = new Date();

      const orderRows = await tx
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

      const order = orderRows[0];
      if (!order) {
        throw new NotFoundError("Order not found.");
      }

      assertPhase34AdminTransition(order, input.toStatus);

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

    return await getAdminOrderDetail(normalized, db);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Orders are temporarily unavailable.");
    }
    throw err;
  }
}
