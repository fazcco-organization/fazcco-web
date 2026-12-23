import { index, int, mysqlTable, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { productVariants } from "./catalog";
import { createdAt, fkId, pk, updatedAt } from "./common";
import { adminUsers } from "./identity";

export const inventory = mysqlTable(
  "inventory",
  {
    id: pk(),
    variantId: fkId("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    onHand: int("on_hand", { unsigned: true }).notNull().default(0),
    reserved: int("reserved", { unsigned: true }).notNull().default(0),
    lowStockThreshold: int("low_stock_threshold", { unsigned: true }).notNull().default(5),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_inventory_variant_id").on(t.variantId)],
);

export const inventoryMovements = mysqlTable(
  "inventory_movements",
  {
    id: pk(),
    variantId: fkId("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    delta: int("delta").notNull(),
    reason: varchar("reason", { length: 48 }).notNull(),
    referenceType: varchar("reference_type", { length: 32 }),
    referenceId: varchar("reference_id", { length: 64 }),
    note: varchar("note", { length: 255 }),
    actorAdminId: fkId("actor_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("idx_inventory_movements_variant_created").on(t.variantId, t.createdAt)],
);
