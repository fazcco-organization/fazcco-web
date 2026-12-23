import { and, eq, lte, sql } from "drizzle-orm";
import { getDb, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import { inventory, inventoryMovements, inventoryReservations, orders, orderStatusHistory } from "@/lib/db/schema";
import { InsufficientStockError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type ReserveLine = { variantId: number; quantity: number; productName?: string };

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
 * Releases expired pending-payment stock reservations and transitions their unpaid orders to `cancelled`.
 * Designed to be called from `/api/jobs/release-reservations` (portable across Vercel Cron & Hostinger cron).
 */
export async function releaseExpiredReservations(db: FazccoDb = getDb(), now = new Date()): Promise<{ ordersCancelled: number; reservationsReleased: number }> {
  const expiredRows = await db
    .select({ orderId: inventoryReservations.orderId })
    .from(inventoryReservations)
    .where(and(eq(inventoryReservations.status, "active"), lte(inventoryReservations.expiresAt, now)));

  const uniqueOrderIds = [...new Set(expiredRows.map((r) => r.orderId))];
  let ordersCancelled = 0;
  let reservationsReleased = 0;

  for (const orderId of uniqueOrderIds) {
    await withTransaction(async (tx) => {
      const orderRows = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const order = orderRows[0];
      if (!order) return;

      // Never release stock for an order whose payment was already captured/paid
      if (order.paymentStatus === "paid") return;

      const released = await releaseOrderReservationsInTx(tx, orderId, "expired", "Pending payment reservation expired");
      reservationsReleased += released;

      if (released > 0 && order.status === "pending_payment") {
        const [upd] = await tx
          .update(orders)
          .set({ status: "cancelled", paymentStatus: "failed", updatedAt: now })
          .where(and(eq(orders.id, orderId), eq(orders.status, "pending_payment")));

        if (upd.affectedRows === 1) {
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
