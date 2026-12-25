import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { classifyDbError, getDb, type FazccoDb } from "@/lib/db";
import { inventory, orderAddresses, orders, products, productVariants, users, type OrderStatus, type PaymentStatus } from "@/lib/db/schema";
import { DatabaseUnavailableError } from "@/lib/errors";

export type DashboardOrderMetrics = {
  totalOrders: number;
  totalRevenuePaise: number;
  pendingOrders: number;
  processingOrders: number;
  shippedOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  pendingPayments: number;
};

export type DashboardInventoryMetrics = {
  activeProducts: number;
  totalUnitsAvailable: number;
  lowStockProducts: number;
  outOfStockProducts: number;
};

export type RecentOrderRow = {
  orderNumber: string;
  createdAt: Date;
  customerDisplayName: string;
  totalPaise: number;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
};

export type AdminDashboardData = {
  orders: DashboardOrderMetrics;
  inventory: DashboardInventoryMetrics;
  recentOrders: RecentOrderRow[];
};

const toInt = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

/**
 * Fetches server-side aggregate metrics and recent orders for the Admin Dashboard.
 * Uses SQL aggregates to avoid loading full tables and omits sensitive customer PII.
 */
export async function getAdminDashboardData(db: FazccoDb = getDb()): Promise<AdminDashboardData> {
  try {
    const [orderAggRows, productAggRows, outOfStockRows, recentRows] = await Promise.all([
      db
        .select({
          totalOrders: sql<number>`COUNT(*)`,
          totalRevenuePaise: sql<number>`COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' AND ${orders.status} NOT IN ('cancelled', 'refunded') THEN ${orders.totalPaise} ELSE 0 END), 0)`,
          pendingOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} IN ('pending_payment', 'confirmed') THEN 1 ELSE 0 END), 0)`,
          processingOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} IN ('processing', 'packed') THEN 1 ELSE 0 END), 0)`,
          shippedOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} IN ('shipped', 'out_for_delivery') THEN 1 ELSE 0 END), 0)`,
          deliveredOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} = 'delivered' THEN 1 ELSE 0 END), 0)`,
          cancelledOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} = 'cancelled' THEN 1 ELSE 0 END), 0)`,
          pendingPayments: sql<number>`COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'pending' AND ${orders.status} NOT IN ('cancelled', 'refunded') THEN 1 ELSE 0 END), 0)`,
        })
        .from(orders),

      db
        .select({
          activeProducts: sql<number>`COUNT(DISTINCT ${products.id})`,
          totalUnitsAvailable: sql<number>`COALESCE(SUM(CASE WHEN ${productVariants.isActive} = true THEN GREATEST(0, COALESCE(${inventory.onHand}, 0) - COALESCE(${inventory.reserved}, 0)) ELSE 0 END), 0)`,
          lowStockProducts: sql<number>`COUNT(DISTINCT CASE WHEN ${productVariants.isActive} = true AND GREATEST(0, COALESCE(${inventory.onHand}, 0) - COALESCE(${inventory.reserved}, 0)) > 0 AND GREATEST(0, COALESCE(${inventory.onHand}, 0) - COALESCE(${inventory.reserved}, 0)) <= COALESCE(${inventory.lowStockThreshold}, 5) THEN ${products.id} ELSE NULL END)`,
        })
        .from(products)
        .leftJoin(productVariants, eq(productVariants.productId, products.id))
        .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
        .where(eq(products.status, "active")),

      db
        .select({
          productId: products.id,
          maxAvail: sql<number>`COALESCE(MAX(CASE WHEN ${productVariants.isActive} = true THEN GREATEST(0, COALESCE(${inventory.onHand}, 0) - COALESCE(${inventory.reserved}, 0)) ELSE 0 END), 0)`,
        })
        .from(products)
        .leftJoin(productVariants, eq(productVariants.productId, products.id))
        .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
        .where(eq(products.status, "active"))
        .groupBy(products.id)
        .having(sql`COALESCE(MAX(CASE WHEN ${productVariants.isActive} = true THEN GREATEST(0, COALESCE(${inventory.onHand}, 0) - COALESCE(${inventory.reserved}, 0)) ELSE 0 END), 0) = 0`),

      db
        .select({
          orderNumber: orders.orderNumber,
          createdAt: orders.createdAt,
          userName: users.name,
          shippingName: orderAddresses.fullName,
          totalPaise: orders.totalPaise,
          paymentStatus: orders.paymentStatus,
          status: orders.status,
        })
        .from(orders)
        .leftJoin(users, eq(orders.userId, users.id))
        .leftJoin(orderAddresses, and(eq(orderAddresses.orderId, orders.id), eq(orderAddresses.kind, "shipping")))
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(8),
    ]);

    const o = orderAggRows[0];
    const p = productAggRows[0];

    return {
      orders: {
        totalOrders: toInt(o?.totalOrders),
        totalRevenuePaise: toInt(o?.totalRevenuePaise),
        pendingOrders: toInt(o?.pendingOrders),
        processingOrders: toInt(o?.processingOrders),
        shippedOrders: toInt(o?.shippedOrders),
        deliveredOrders: toInt(o?.deliveredOrders),
        cancelledOrders: toInt(o?.cancelledOrders),
        pendingPayments: toInt(o?.pendingPayments),
      },
      inventory: {
        activeProducts: toInt(p?.activeProducts),
        totalUnitsAvailable: toInt(p?.totalUnitsAvailable),
        lowStockProducts: toInt(p?.lowStockProducts),
        outOfStockProducts: outOfStockRows.length,
      },
      recentOrders: recentRows.map((row) => ({
        orderNumber: row.orderNumber,
        createdAt: row.createdAt,
        customerDisplayName: row.userName?.trim() || row.shippingName?.trim() || "Guest",
        totalPaise: row.totalPaise,
        paymentStatus: row.paymentStatus,
        status: row.status,
      })),
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Dashboard data is temporarily unavailable.");
    }
    throw err;
  }
}
