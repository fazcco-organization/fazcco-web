import "server-only";
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLog } from "@/features/admin/audit";
import { classifyDbError, getDb, withTransaction, type FazccoDb } from "@/lib/db";
import { adminUsers, inventory, inventoryMovements, products, productVariants } from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, NotFoundError, ValidationError } from "@/lib/errors";

export type InventoryStockStatus = "in_stock" | "low_stock" | "out_of_stock";

export type InventoryOverviewMetrics = {
  trackedVariants: number;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  lowStockVariants: number;
  outOfStockVariants: number;
};

export type AdminInventoryItemDto = {
  variantPublicId: string;
  productPublicId: string;
  productName: string;
  productStatus: "draft" | "active" | "archived";
  variantLabel: string;
  sku: string;
  isVariantActive: boolean;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  stockStatus: InventoryStockStatus;
  updatedAt: Date;
};

export type AdminInventoryListResult = {
  overview: InventoryOverviewMetrics;
  items: AdminInventoryItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type InventoryMovementDto = {
  id: number;
  delta: number;
  reason: string;
  category: "manual" | "order";
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  actorAdminName: string | null;
  createdAt: Date;
};

export type InventoryMovementsResult = {
  variantPublicId: string;
  productName: string;
  variantLabel: string;
  sku: string;
  onHand: number;
  reserved: number;
  available: number;
  items: InventoryMovementDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type InventoryActor = {
  adminId: number;
  adminPublicId: string;
  ip?: string | null;
};

const MANUAL_REASONS = new Set(["initial_stock", "manual_increase", "manual_decrease", "manual_correction"]);
const ORDER_REASONS = new Set(["order_reserved", "reservation_released", "reservation_expired", "order_committed", "order_cancelled_restored"]);

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

export function computeAvailableStock(onHand: number, reserved: number): number {
  return Math.max(0, onHand - reserved);
}

export function classifyStockStatus(available: number, lowStockThreshold: number): InventoryStockStatus {
  if (available <= 0) return "out_of_stock";
  if (available <= lowStockThreshold) return "low_stock";
  return "in_stock";
}

export async function listAdminInventory(
  opts: {
    q?: string;
    stockStatus?: "all" | InventoryStockStatus;
    sort?: "updated_desc" | "available_asc" | "available_desc" | "sku_asc";
    page?: number;
    pageSize?: number;
  } = {},
  db: FazccoDb = getDb(),
): Promise<AdminInventoryListResult> {
  try {
    const pageSize = Math.max(1, Math.min(100, opts.pageSize ?? 25));
    const page = Math.max(1, opts.page ?? 1);
    const offset = (page - 1) * pageSize;

    const availableExpr = sql<number>`GREATEST(0, CAST(${inventory.onHand} AS SIGNED) - CAST(${inventory.reserved} AS SIGNED))`;

    const conditions: SQL[] = [];
    if (opts.q?.trim()) {
      const pattern = `%${escapeLike(opts.q.trim())}%`;
      const qCond = or(
        like(products.name, pattern),
        like(productVariants.label, pattern),
        like(productVariants.sku, pattern),
      );
      if (qCond) conditions.push(qCond);
    }
    if (opts.stockStatus === "out_of_stock") {
      conditions.push(sql`${availableExpr} = 0`);
    } else if (opts.stockStatus === "low_stock") {
      conditions.push(sql`${availableExpr} > 0 AND ${availableExpr} <= ${inventory.lowStockThreshold}`);
    } else if (opts.stockStatus === "in_stock") {
      conditions.push(sql`${availableExpr} > ${inventory.lowStockThreshold}`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const orderByClauses =
      opts.sort === "available_asc"
        ? [asc(availableExpr), asc(productVariants.sku)]
        : opts.sort === "available_desc"
          ? [desc(availableExpr), asc(productVariants.sku)]
          : opts.sort === "sku_asc"
            ? [asc(productVariants.sku)]
            : [desc(inventory.updatedAt), asc(productVariants.sku)];

    const [overviewRows, countRows, rows] = await Promise.all([
      db
        .select({
          trackedVariants: sql<number>`COUNT(*)`,
          totalOnHand: sql<number>`COALESCE(SUM(${inventory.onHand}), 0)`,
          totalReserved: sql<number>`COALESCE(SUM(${inventory.reserved}), 0)`,
          totalAvailable: sql<number>`COALESCE(SUM(${availableExpr}), 0)`,
          lowStockVariants: sql<number>`COALESCE(SUM(CASE WHEN ${availableExpr} > 0 AND ${availableExpr} <= ${inventory.lowStockThreshold} THEN 1 ELSE 0 END), 0)`,
          outOfStockVariants: sql<number>`COALESCE(SUM(CASE WHEN ${availableExpr} = 0 THEN 1 ELSE 0 END), 0)`,
        })
        .from(inventory),
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(inventory)
        .innerJoin(productVariants, eq(inventory.variantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(whereClause),
      db
        .select({
          variantPublicId: productVariants.publicId,
          productPublicId: products.publicId,
          productName: products.name,
          productStatus: products.status,
          variantLabel: productVariants.label,
          sku: productVariants.sku,
          isVariantActive: productVariants.isActive,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
          lowStockThreshold: inventory.lowStockThreshold,
          updatedAt: inventory.updatedAt,
        })
        .from(inventory)
        .innerJoin(productVariants, eq(inventory.variantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(whereClause)
        .orderBy(...orderByClauses)
        .limit(pageSize)
        .offset(offset),
    ]);

    const ov = overviewRows[0];
    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      overview: {
        trackedVariants: Number(ov?.trackedVariants ?? 0),
        totalOnHand: Number(ov?.totalOnHand ?? 0),
        totalReserved: Number(ov?.totalReserved ?? 0),
        totalAvailable: Number(ov?.totalAvailable ?? 0),
        lowStockVariants: Number(ov?.lowStockVariants ?? 0),
        outOfStockVariants: Number(ov?.outOfStockVariants ?? 0),
      },
      items: rows.map((r) => {
        const available = computeAvailableStock(r.onHand, r.reserved);
        return {
          variantPublicId: r.variantPublicId,
          productPublicId: r.productPublicId,
          productName: r.productName,
          productStatus: r.productStatus,
          variantLabel: r.variantLabel,
          sku: r.sku,
          isVariantActive: r.isVariantActive,
          onHand: r.onHand,
          reserved: r.reserved,
          available,
          lowStockThreshold: r.lowStockThreshold,
          stockStatus: classifyStockStatus(available, r.lowStockThreshold),
          updatedAt: r.updatedAt,
        };
      }),
      total,
      page,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Inventory is temporarily unavailable.");
    }
    throw err;
  }
}

/**
 * Concurrency-safe manual stock adjustment.
 * Never touches `reserved` and enforces `on_hand >= reserved` at the database level
 * using optimistic concurrency + conditional SQL update.
 */
export async function adjustInventoryStock(
  variantPublicId: string,
  input: {
    mode: "increase" | "decrease" | "set";
    quantity: number;
    reason: "initial_stock" | "manual_increase" | "manual_decrease" | "manual_correction";
    note: string;
  },
  actor: InventoryActor,
  db: FazccoDb = getDb(),
): Promise<{
  variantPublicId: string;
  onHand: number;
  reserved: number;
  available: number;
  delta: number;
}> {
  try {
    const result = await withTransaction(async (tx) => {
      const rows = await tx
        .select({
          variantId: productVariants.id,
          sku: productVariants.sku,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
        })
        .from(productVariants)
        .innerJoin(inventory, eq(inventory.variantId, productVariants.id))
        .where(eq(productVariants.publicId, variantPublicId))
        .limit(1);

      const current = rows[0];
      if (!current) {
        throw new NotFoundError("Variant inventory record not found.");
      }

      const delta =
        input.mode === "increase"
          ? input.quantity
          : input.mode === "decrease"
            ? -input.quantity
            : input.quantity - current.onHand;

      if (delta === 0) {
        throw new ValidationError("Resulting on-hand quantity is unchanged.");
      }

      const nextOnHand = current.onHand + delta;
      if (nextOnHand < 0 || nextOnHand < current.reserved) {
        throw new ConflictError(
          `Cannot set on-hand stock to ${nextOnHand} because ${current.reserved} unit(s) are currently reserved by orders.`,
        );
      }

      const now = new Date();
      const [upd] = await tx
        .update(inventory)
        .set({
          onHand: sql`CAST(${inventory.onHand} AS SIGNED) + ${delta}`,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventory.variantId, current.variantId),
            eq(inventory.onHand, current.onHand),
            eq(inventory.reserved, current.reserved),
            sql`CAST(${inventory.onHand} AS SIGNED) + ${delta} >= CAST(${inventory.reserved} AS SIGNED)`,
          ),
        );

      if (upd.affectedRows !== 1) {
        throw new ConflictError("Inventory changed concurrently. Refresh and try again.");
      }

      await tx.insert(inventoryMovements).values({
        variantId: current.variantId,
        delta,
        reason: input.reason,
        referenceType: "admin_adjustment",
        referenceId: actor.adminPublicId,
        note: input.note.trim(),
        actorAdminId: actor.adminId,
      });

      return {
        sku: current.sku,
        previousOnHand: current.onHand,
        onHand: nextOnHand,
        reserved: current.reserved,
        available: computeAvailableStock(nextOnHand, current.reserved),
        delta,
      };
    }, db);

    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "inventory.adjust",
        entityType: "inventory",
        entityId: variantPublicId,
        metadata: {
          sku: result.sku,
          mode: input.mode,
          reason: input.reason,
          delta: result.delta,
          previousOnHand: result.previousOnHand,
          newOnHand: result.onHand,
          reserved: result.reserved,
        },
        ip: actor.ip,
      },
      db,
    );

    return {
      variantPublicId,
      onHand: result.onHand,
      reserved: result.reserved,
      available: result.available,
      delta: result.delta,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Inventory is temporarily unavailable.");
    }
    throw err;
  }
}

export async function updateInventoryThreshold(
  variantPublicId: string,
  lowStockThreshold: number,
  actor: InventoryActor,
  db: FazccoDb = getDb(),
): Promise<{ variantPublicId: string; lowStockThreshold: number }> {
  try {
    const updated = await withTransaction(async (tx) => {
      const rows = await tx
        .select({
          variantId: productVariants.id,
          sku: productVariants.sku,
          previousThreshold: inventory.lowStockThreshold,
        })
        .from(productVariants)
        .innerJoin(inventory, eq(inventory.variantId, productVariants.id))
        .where(eq(productVariants.publicId, variantPublicId))
        .limit(1);

      const current = rows[0];
      if (!current) {
        throw new NotFoundError("Variant inventory record not found.");
      }

      await tx
        .update(inventory)
        .set({ lowStockThreshold, updatedAt: new Date() })
        .where(eq(inventory.variantId, current.variantId));

      return current;
    }, db);

    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "inventory.threshold_update",
        entityType: "inventory",
        entityId: variantPublicId,
        metadata: {
          sku: updated.sku,
          previousThreshold: updated.previousThreshold,
          newThreshold: lowStockThreshold,
        },
        ip: actor.ip,
      },
      db,
    );

    return { variantPublicId, lowStockThreshold };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Inventory is temporarily unavailable.");
    }
    throw err;
  }
}

export async function listVariantMovements(
  variantPublicId: string,
  opts: { reasonGroup?: "all" | "manual" | "orders"; page?: number; pageSize?: number } = {},
  db: FazccoDb = getDb(),
): Promise<InventoryMovementsResult> {
  try {
    const headerRows = await db
      .select({
        variantId: productVariants.id,
        productName: products.name,
        variantLabel: productVariants.label,
        sku: productVariants.sku,
        onHand: inventory.onHand,
        reserved: inventory.reserved,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .innerJoin(inventory, eq(inventory.variantId, productVariants.id))
      .where(eq(productVariants.publicId, variantPublicId))
      .limit(1);

    const header = headerRows[0];
    if (!header) {
      throw new NotFoundError("Variant inventory record not found.");
    }

    const pageSize = Math.max(1, Math.min(50, opts.pageSize ?? 15));
    const page = Math.max(1, opts.page ?? 1);
    const offset = (page - 1) * pageSize;

    const conditions: SQL[] = [eq(inventoryMovements.variantId, header.variantId)];
    if (opts.reasonGroup === "manual") {
      conditions.push(inArray(inventoryMovements.reason, Array.from(MANUAL_REASONS)));
    } else if (opts.reasonGroup === "orders") {
      conditions.push(inArray(inventoryMovements.reason, Array.from(ORDER_REASONS)));
    }
    const whereClause = and(...conditions);

    const [countRows, rows] = await Promise.all([
      db.select({ count: sql<number>`COUNT(*)` }).from(inventoryMovements).where(whereClause),
      db
        .select({
          id: inventoryMovements.id,
          delta: inventoryMovements.delta,
          reason: inventoryMovements.reason,
          referenceType: inventoryMovements.referenceType,
          referenceId: inventoryMovements.referenceId,
          note: inventoryMovements.note,
          actorAdminName: adminUsers.name,
          createdAt: inventoryMovements.createdAt,
        })
        .from(inventoryMovements)
        .leftJoin(adminUsers, eq(inventoryMovements.actorAdminId, adminUsers.id))
        .where(whereClause)
        .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.id))
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      variantPublicId,
      productName: header.productName,
      variantLabel: header.variantLabel,
      sku: header.sku,
      onHand: header.onHand,
      reserved: header.reserved,
      available: computeAvailableStock(header.onHand, header.reserved),
      items: rows.map((r) => ({
        id: r.id,
        delta: r.delta,
        reason: r.reason,
        category: MANUAL_REASONS.has(r.reason) ? "manual" : "order",
        referenceType: r.referenceType,
        referenceId: r.referenceId,
        note: r.note,
        actorAdminName: r.actorAdminName ?? null,
        createdAt: r.createdAt,
      })),
      total,
      page,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Inventory movements are temporarily unavailable.");
    }
    throw err;
  }
}
