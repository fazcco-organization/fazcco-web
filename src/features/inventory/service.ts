import { and, asc, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { releaseCouponUsageInTx } from "@/features/coupons/service";
import { getDb, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import { inventory, inventoryMovements, inventoryReservations, orders, orderStatusHistory } from "@/lib/db/schema";
import { ConflictError, InsufficientStockError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type ReserveLine = { variantId: number; quantity: number; productName?: string };
export type CommitOrderReservationsInput = {
  orderId: number;
  expectedItems: { variantId: number | null; quantity: number }[];
  actorAdminId?: number | null;
  now?: Date;
};

/**
 * Atomically reserves stock for an order inside an active transaction.
 * Sorts by `variantId ASC` to avoid lock-order deadlocks and uses a conditional SQL update
 * (`on_hand - reserved >= quantity`) so concurrent checkouts can NEVER oversell stock.
 */
export async function reserveInventoryForOrder(
  tx: DbExecutor,
  lines: ReserveLine[],
  orderId: number,
  expiresAt: Date,
): Promise<void> {
  const sorted = [...lines].sort((a, b) => a.variantId - b.variantId);
  const now = new Date();

  for (const line of sorted) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new InsufficientStockError("Invalid quantity requested.", { variantId: line.variantId });
    }

    const [updateResult] = await tx
      .update(inventory)
      .set({
        reserved: sql`${inventory.reserved} + ${line.quantity}`,
        updatedAt: now,
      })
      .where(and(eq(inventory.variantId, line.variantId), sql`CAST(${inventory.onHand} AS SIGNED) - CAST(${inventory.reserved} AS SIGNED) >= ${line.quantity}`));

    if (updateResult.affectedRows !== 1) {
      const currentRows = await tx
        .select({ onHand: inventory.onHand, reserved: inventory.reserved })
        .from(inventory)
        .where(eq(inventory.variantId, line.variantId))
        .limit(1);
      const current = currentRows[0];
      const available = current ? Math.max(0, current.onHand - current.reserved) : 0;
      const label = line.productName ? `"${line.productName}"` : "an item in your bag";
      throw new InsufficientStockError(
        available > 0 ? `Only ${available} left in stock for ${label}.` : `${label} is currently out of stock.`,
        { variantId: line.variantId, available },
      );
    }

    await tx.insert(inventoryReservations).values({
      publicId: ulid(),
      variantId: line.variantId,
      orderId,
      quantity: line.quantity,
      status: "active",
      expiresAt,
    });

    await tx.insert(inventoryMovements).values({
      variantId: line.variantId,
      delta: -line.quantity,
      reason: "order_reserved",
      referenceType: "order",
      referenceId: String(orderId),
      note: "Stock reserved for pending order",
    });
  }
}

/**
 * Safely releases all still-active reservations for an order inside a transaction.
 * Idempotent: conditional `status = 'active'` check ensures a reservation is never released twice.
 */
export async function releaseOrderReservationsInTx(
  tx: DbExecutor,
  orderId: number,
  targetStatus: "released" | "expired" = "released",
  note = "Stock reservation released",
): Promise<number> {
  const activeRows = await tx
    .select()
    .from(inventoryReservations)
    .where(and(eq(inventoryReservations.orderId, orderId), eq(inventoryReservations.status, "active")));

  const now = new Date();
  let releasedCount = 0;

  for (const res of activeRows.sort((a, b) => a.variantId - b.variantId)) {
    const [upd] = await tx
      .update(inventoryReservations)
      .set({ status: targetStatus, releasedAt: now })
      .where(and(eq(inventoryReservations.id, res.id), eq(inventoryReservations.status, "active")));

    if (upd.affectedRows !== 1) continue;

    await tx
      .update(inventory)
      .set({
        reserved: sql`GREATEST(0, CAST(${inventory.reserved} AS SIGNED) - ${res.quantity})`,
        updatedAt: now,
      })
      .where(eq(inventory.variantId, res.variantId));

    await tx.insert(inventoryMovements).values({
      variantId: res.variantId,
      delta: res.quantity,
      reason: targetStatus === "expired" ? "reservation_expired" : "reservation_released",
      referenceType: "order",
      referenceId: String(orderId),
      note,
    });

    releasedCount++;
  }

  return releasedCount;
}

/**
 * Idempotently restores committed stock when a confirmed COD order is cancelled.
 * Uses a conditional `status = 'committed'` update so concurrent or repeated cancellations
 * can never double-restock `inventory.on_hand`.
 */
export async function restockCommittedOrderReservationsInTx(
  tx: DbExecutor,
  orderId: number,
  note = "Committed stock restored on order cancellation",
  actorAdminId?: number | null,
): Promise<number> {
  const committedRows = await tx
    .select()
    .from(inventoryReservations)
    .where(and(eq(inventoryReservations.orderId, orderId), eq(inventoryReservations.status, "committed")));

  const now = new Date();
  let restockedCount = 0;

  for (const res of committedRows.sort((a, b) => a.variantId - b.variantId)) {
    const [upd] = await tx
      .update(inventoryReservations)
      .set({ status: "released", releasedAt: now })
      .where(and(eq(inventoryReservations.id, res.id), eq(inventoryReservations.status, "committed")));

    if (upd.affectedRows !== 1) continue;

    await tx
      .update(inventory)
      .set({
        onHand: sql`${inventory.onHand} + ${res.quantity}`,
        updatedAt: now,
      })
      .where(eq(inventory.variantId, res.variantId));

    await tx.insert(inventoryMovements).values({
      variantId: res.variantId,
      delta: res.quantity,
      reason: "order_cancelled_restock",
      referenceType: "order",
      referenceId: String(orderId),
      note,
      actorAdminId: actorAdminId ?? null,
    });

    restockedCount++;
  }

  return restockedCount;
}

/**
 * Atomically commits all active stock reservations for an order inside an active transaction.
 * Fails closed if any reservation is non-active, expired, duplicated, missing, or mismatched
 * against the immutable `order_items` quantities.
 */
export async function commitOrderReservationsInTx(
  tx: DbExecutor,
  input: CommitOrderReservationsInput,
): Promise<number> {
  const now = input.now ?? new Date();

  if (input.expectedItems.length === 0) {
    throw new ConflictError("Order has no items to commit inventory for.");
  }

  const expectedByVariant = new Map<number, number>();
  for (const item of input.expectedItems) {
    if (item.variantId === null || !Number.isInteger(item.variantId) || item.variantId <= 0) {
      throw new ConflictError("Order item is missing a valid variant reference; cannot verify reservation.");
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new ConflictError("Order item has an invalid quantity.");
    }
    expectedByVariant.set(item.variantId, (expectedByVariant.get(item.variantId) ?? 0) + item.quantity);
  }

  const allReservations = await tx
    .select()
    .from(inventoryReservations)
    .where(eq(inventoryReservations.orderId, input.orderId))
    .orderBy(asc(inventoryReservations.variantId), asc(inventoryReservations.id));

  if (allReservations.length === 0) {
    throw new ConflictError("Order inventory reservations are missing.");
  }

  const seenByVariant = new Map<number, number>();
  for (const res of allReservations) {
    if (res.status !== "active") {
      throw new ConflictError("Order inventory reservations are in an inconsistent state and cannot be committed.");
    }
    if (res.expiresAt <= now) {
      throw new ConflictError("Order reservation has expired and cannot be confirmed.");
    }
    if (seenByVariant.has(res.variantId)) {
      throw new ConflictError("Duplicate inventory reservations detected for order.");
    }
    if (!expectedByVariant.has(res.variantId)) {
      throw new ConflictError("Order has unexpected inventory reservations not matching order items.");
    }
    seenByVariant.set(res.variantId, res.quantity);
  }

  if (seenByVariant.size !== expectedByVariant.size) {
    throw new ConflictError("Order inventory reservations are missing or incomplete.");
  }
  for (const [variantId, expectedQty] of expectedByVariant.entries()) {
    if (seenByVariant.get(variantId) !== expectedQty) {
      throw new ConflictError("Order inventory reservation quantities do not match order items.");
    }
  }

  for (const res of allReservations) {
    const [resUpd] = await tx
      .update(inventoryReservations)
      .set({ status: "committed" })
      .where(and(eq(inventoryReservations.id, res.id), eq(inventoryReservations.status, "active")));

    if (resUpd.affectedRows !== 1) {
      throw new ConflictError("Order inventory reservation changed concurrently.");
    }

    const [invUpd] = await tx
      .update(inventory)
      .set({
        onHand: sql`CAST(${inventory.onHand} AS SIGNED) - ${res.quantity}`,
        reserved: sql`CAST(${inventory.reserved} AS SIGNED) - ${res.quantity}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(inventory.variantId, res.variantId),
          sql`CAST(${inventory.onHand} AS SIGNED) >= ${res.quantity}`,
          sql`CAST(${inventory.reserved} AS SIGNED) >= ${res.quantity}`,
        ),
      );

    if (invUpd.affectedRows !== 1) {
      throw new ConflictError("Inventory state changed concurrently; cannot commit reservation.");
    }

    await tx.insert(inventoryMovements).values({
      variantId: res.variantId,
      delta: 0,
      reason: "order_committed",
      referenceType: "order",
      referenceId: String(input.orderId),
      note: `onHand -${res.quantity}; reserved -${res.quantity}; available unchanged`,
      actorAdminId: input.actorAdminId ?? null,
    });
  }

  return allReservations.length;
}

/**
 * Releases expired pending-payment stock reservations and transitions their unpaid orders to `cancelled`.
 * Designed to be called both from `/api/jobs/release-reservations` and lazily when checkout/quote
 * encounters insufficient stock, so expired 20-minute reservations never block stock for hours.
 */
export async function releaseExpiredReservations(
  db: FazccoDb = getDb(),
  now = new Date(),
  opts: { variantIds?: number[]; limit?: number } = {},
): Promise<{ ordersCancelled: number; reservationsReleased: number }> {
  if (opts.variantIds && opts.variantIds.length === 0) {
    return { ordersCancelled: 0, reservationsReleased: 0 };
  }

  const limit = Math.max(1, Math.min(200, opts.limit ?? 50));
  const conditions = [eq(inventoryReservations.status, "active"), lte(inventoryReservations.expiresAt, now)];
  if (opts.variantIds && opts.variantIds.length > 0) {
    conditions.push(inArray(inventoryReservations.variantId, opts.variantIds));
  }

  const expiredRows = await db
    .select({ orderId: inventoryReservations.orderId })
    .from(inventoryReservations)
    .where(and(...conditions))
    .limit(limit);

  const uniqueOrderIds = [...new Set(expiredRows.map((r) => r.orderId))];
  let ordersCancelled = 0;
  let reservationsReleased = 0;

  for (const orderId of uniqueOrderIds) {
    await withTransaction(async (tx) => {
      const orderRows = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const order = orderRows[0];
      if (!order) return;

      // Never release stock for paid, non-pending, or still-valid unexpired orders
      if (order.paymentStatus === "paid") return;
      if (order.status !== "pending_payment") return;
      if (order.reservationExpiresAt && order.reservationExpiresAt > now) return;

      const released = await releaseOrderReservationsInTx(tx, orderId, "expired", "Pending payment reservation expired");
      reservationsReleased += released;

      if (released > 0) {
        const nextPaymentStatus = order.paymentStatus === "authorized" ? "authorized" : "failed";
        const [upd] = await tx
          .update(orders)
          .set({ status: "cancelled", paymentStatus: nextPaymentStatus, updatedAt: now })
          .where(and(eq(orders.id, orderId), eq(orders.status, "pending_payment"), ne(orders.paymentStatus, "paid")));

        if (upd.affectedRows === 1) {
          await releaseCouponUsageInTx(tx, orderId);
          await tx.insert(orderStatusHistory).values({
            orderId,
            fromStatus: "pending_payment",
            toStatus: "cancelled",
            note: "Payment reservation expired before confirmation",
            actorType: "system",
          });
          ordersCancelled++;
        }
      }
    }, db);
  }

  return { ordersCancelled, reservationsReleased };
}
