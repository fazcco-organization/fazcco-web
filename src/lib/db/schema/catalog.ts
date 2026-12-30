import { boolean, index, int, mysqlEnum, mysqlTable, primaryKey, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, fkId, paise, pk, publicId, updatedAt } from "./common";
import { mediaAssets } from "./media";

export const categories = mysqlTable(
  "categories",
  {
    id: pk(),
    publicId: publicId(),
    slug: varchar("slug", { length: 120 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    parentId: fkId("parent_id"),
    imageAssetId: fkId("image_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
    sortOrder: int("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    seoTitle: varchar("seo_title", { length: 160 }),
    seoDescription: varchar("seo_description", { length: 320 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_categories_slug").on(t.slug),
    index("idx_categories_active_sort").on(t.isActive, t.sortOrder),
    index("idx_categories_parent_id").on(t.parentId),
  ],
);

export const products = mysqlTable(
  "products",
  {
    id: pk(),
    publicId: publicId(),
    slug: varchar("slug", { length: 160 }).notNull(),
    name: varchar("name", { length: 180 }).notNull(),
    stepLabel: varchar("step_label", { length: 64 }).notNull().default("Skincare"),
    description: text("description").notNull(),
    ingredientsJson: text("ingredients_json"),
    howToUseJson: text("how_to_use_json"),
    additionalInfo: text("additional_info"),
    faqsJson: text("faqs_json"),
    status: mysqlEnum("status", ["draft", "active", "archived"]).notNull().default("draft"),
    isFeatured: boolean("is_featured").notNull().default(false),
    packStyle: varchar("pack_style", { length: 32 }).notNull().default("jar"),
    tint: varchar("tint", { length: 16 }).notNull().default("#e5d6bb"),
    seoTitle: varchar("seo_title", { length: 160 }),
    seoDescription: varchar("seo_description", { length: 320 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_products_slug").on(t.slug),
    index("idx_products_status_featured").on(t.status, t.isFeatured),
    index("idx_products_name").on(t.name),
  ],
);

export const productCategories = mysqlTable(
  "product_categories",
  {
    productId: fkId("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    categoryId: fkId("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").notNull().default(false),
  },
  (t) => [
    primaryKey({ name: "pk_product_categories", columns: [t.productId, t.categoryId] }),
    index("idx_product_categories_cat_prod").on(t.categoryId, t.productId),
  ],
);

export const productVariants = mysqlTable(
  "product_variants",
  {
    id: pk(),
    publicId: publicId(),
    productId: fkId("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: varchar("sku", { length: 80 }).notNull(),
    label: varchar("label", { length: 80 }).notNull(),
    pricePaise: paise("price_paise").notNull(),
    salePricePaise: paise("sale_price_paise"),
    sortOrder: int("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_product_variants_sku").on(t.sku),
    index("idx_product_variants_product_active").on(t.productId, t.isActive, t.sortOrder),
  ],
);

export const productImages = mysqlTable(
  "product_images",
  {
    id: pk(),
    productId: fkId("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    assetId: fkId("asset_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "restrict" }),
    sortOrder: int("sort_order").notNull().default(0),
    altText: varchar("alt_text", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_product_images_product_asset").on(t.productId, t.assetId),
    index("idx_product_images_product_sort").on(t.productId, t.sortOrder),
    index("idx_product_images_asset_id").on(t.assetId),
  ],
);
