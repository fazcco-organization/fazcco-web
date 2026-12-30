import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor, type FazccoDb } from "@/lib/db";
import { categories, inventory, mediaAssets, productCategories, productImages, products, productVariants } from "@/lib/db/schema";
import {
  parseProductFaqsJson,
  parseProductHowToUseJson,
  parseProductIngredientsJson,
} from "./supplementary";
import type { Category, PackStyle, Product, ProductImage, ProductVariant } from "./types";
import type { ProductSortOption } from "./sort";

const VALID_PACK_STYLES = new Set<PackStyle>(["box", "creamBox", "sachet", "jar", "pump", "dropper"]);

function toPackStyle(raw: string): PackStyle {
  return VALID_PACK_STYLES.has(raw as PackStyle) ? (raw as PackStyle) : "jar";
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

export type AuthoritativeVariant = {
  id: number;
  publicId: string;
  productId: number;
  productPublicId: string;
  productSlug: string;
  productName: string;
  productStatus: "draft" | "active" | "archived";
  packStyle: PackStyle;
  tint: string;
  sku: string;
  label: string;
  pricePaise: number;
  salePricePaise: number | null;
  effectivePricePaise: number;
  isActive: boolean;
  onHand: number;
  reserved: number;
  availableStock: number;
  imageUrl: string | null;
};

async function hydrateProducts(productRows: (typeof products.$inferSelect)[], db: DbExecutor): Promise<Product[]> {
  if (productRows.length === 0) return [];
  const productIds = productRows.map((p) => p.id);

  const [variantRows, imageRows, catRows] = await Promise.all([
    db
      .select({
        id: productVariants.id,
        publicId: productVariants.publicId,
        productId: productVariants.productId,
        sku: productVariants.sku,
        label: productVariants.label,
        pricePaise: productVariants.pricePaise,
        salePricePaise: productVariants.salePricePaise,
        sortOrder: productVariants.sortOrder,
        onHand: inventory.onHand,
        reserved: inventory.reserved,
      })
      .from(productVariants)
      .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
      .where(and(inArray(productVariants.productId, productIds), eq(productVariants.isActive, true)))
      .orderBy(asc(productVariants.sortOrder), asc(productVariants.id)),

    db
      .select({
        productId: productImages.productId,
        url: mediaAssets.secureUrl,
        alt: productImages.altText,
        assetAlt: mediaAssets.altText,
        width: mediaAssets.width,
        height: mediaAssets.height,
        sortOrder: productImages.sortOrder,
      })
      .from(productImages)
      .innerJoin(mediaAssets, eq(productImages.assetId, mediaAssets.id))
      .where(inArray(productImages.productId, productIds))
      .orderBy(asc(productImages.sortOrder), asc(productImages.id)),

    db
      .select({
        productId: productCategories.productId,
        isPrimary: productCategories.isPrimary,
        slug: categories.slug,
        name: categories.name,
      })
      .from(productCategories)
      .innerJoin(categories, eq(productCategories.categoryId, categories.id))
      .where(and(inArray(productCategories.productId, productIds), eq(categories.isActive, true)))
      .orderBy(desc(productCategories.isPrimary), asc(categories.sortOrder)),
  ]);

  const variantsByProduct = new Map<number, ProductVariant[]>();
  for (const v of variantRows) {
    const available = Math.max(0, (v.onHand ?? 0) - (v.reserved ?? 0));
    const list = variantsByProduct.get(v.productId) ?? [];
    list.push({
      id: v.publicId,
      sku: v.sku,
      label: v.label,
      pricePaise: v.pricePaise,
      salePricePaise: v.salePricePaise ?? undefined,
      inStock: available > 0,
    });
    variantsByProduct.set(v.productId, list);
  }

  const imagesByProduct = new Map<number, ProductImage[]>();
  for (const img of imageRows) {
    const list = imagesByProduct.get(img.productId) ?? [];
    list.push({
      url: img.url,
      alt: img.alt ?? img.assetAlt ?? "",
      width: img.width ?? 800,
      height: img.height ?? 725,
    });
    imagesByProduct.set(img.productId, list);
  }

  const primaryCatByProduct = new Map<number, Category>();
  for (const c of catRows) {
    if (!primaryCatByProduct.has(c.productId)) {
      primaryCatByProduct.set(c.productId, { slug: c.slug, name: c.name });
    }
  }

  const hydrated: Product[] = [];
  for (const p of productRows) {
    const variants = variantsByProduct.get(p.id) ?? [];
    if (variants.length === 0) continue; // Active products without an active variant are never sellable
    const cat = primaryCatByProduct.get(p.id) ?? { slug: "skincare", name: "Skincare" };
    hydrated.push({
      id: p.publicId,
      slug: p.slug,
      name: p.name,
      categorySlug: cat.slug,
      categoryName: cat.name,
      step: p.stepLabel,
      description: p.description,
      ingredients: parseProductIngredientsJson(p.ingredientsJson),
      howToUse: parseProductHowToUseJson(p.howToUseJson),
      additionalInfo: p.additionalInfo ?? null,
      faqs: parseProductFaqsJson(p.faqsJson),
      packStyle: toPackStyle(p.packStyle),
      tint: p.tint,
      images: imagesByProduct.get(p.id) ?? [],
      variants,
    });
  }
  return hydrated;
}

export async function listActiveCategoriesRepo(db: FazccoDb = getDb()): Promise<Category[]> {
  const rows = await db
    .select({ slug: categories.slug, name: categories.name })
    .from(categories)
    .where(eq(categories.isActive, true))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  return rows;
}

export async function listActiveProductsRepo(
  opts: { categorySlug?: string; query?: string; sort?: ProductSortOption; page?: number; pageSize?: number },
  db: FazccoDb = getDb(),
): Promise<{ items: Product[]; total: number; page: number; pageSize: number; catalogueEmpty: boolean }> {
  const pageSize = Math.max(1, Math.min(48, opts.pageSize ?? 12));
  const page = Math.max(1, opts.page ?? 1);
  const offset = (page - 1) * pageSize;

  const totalCatalogueRow = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(products)
    .where(eq(products.status, "active"));
  const catalogueEmpty = Number(totalCatalogueRow[0]?.count ?? 0) === 0;

  const conditions = [eq(products.status, "active")];

  if (opts.categorySlug) {
    const catRows = await db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.slug, opts.categorySlug), eq(categories.isActive, true)))
      .limit(1);
    const cat = catRows[0];
    if (!cat) {
      return { items: [], total: 0, page, pageSize, catalogueEmpty };
    }
    const linked = await db
      .select({ productId: productCategories.productId })
      .from(productCategories)
      .where(eq(productCategories.categoryId, cat.id));
    if (linked.length === 0) {
      return { items: [], total: 0, page, pageSize, catalogueEmpty };
    }
    conditions.push(inArray(products.id, linked.map((r) => r.productId)));
  }

  const trimmed = opts.query?.trim();
  if (trimmed) {
    const pattern = `%${escapeLike(trimmed)}%`;
    conditions.push(or(like(products.name, pattern), like(products.stepLabel, pattern), like(products.description, pattern))!);
  }

  const whereClause = and(...conditions);

  const minEffectivePriceExpr = sql<number>`COALESCE((SELECT MIN(COALESCE(${productVariants.salePricePaise}, ${productVariants.pricePaise})) FROM ${productVariants} WHERE ${productVariants.productId} = ${products.id} AND ${productVariants.isActive} = true), 0)`;

  const orderByClauses = (() => {
    switch (opts.sort) {
      case "newest":
        return [desc(products.createdAt), asc(products.id)];
      case "price_asc":
        return [asc(minEffectivePriceExpr), asc(products.id)];
      case "price_desc":
        return [desc(minEffectivePriceExpr), asc(products.id)];
      case "name_asc":
        return [asc(products.name), asc(products.id)];
      case "featured":
      default:
        return [desc(products.isFeatured), desc(products.createdAt), asc(products.id)];
    }
  })();

  const [countRows, pageRows] = await Promise.all([
    db.select({ count: sql<number>`COUNT(*)` }).from(products).where(whereClause),
    db
      .select()
      .from(products)
      .where(whereClause)
      .orderBy(...orderByClauses)
      .limit(pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  const items = await hydrateProducts(pageRows, db);
  return { items, total, page, pageSize, catalogueEmpty };
}

export async function getActiveProductBySlugRepo(slug: string, db: FazccoDb = getDb()): Promise<Product | null> {
  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.slug, slug), eq(products.status, "active")))
    .limit(1);
  if (rows.length === 0) return null;
  const hydrated = await hydrateProducts(rows, db);
  return hydrated[0] ?? null;
}

export async function getFeaturedProductsRepo(limit = 8, db: FazccoDb = getDb()): Promise<Product[]> {
  const rows = await db
    .select()
    .from(products)
    .where(eq(products.status, "active"))
    .orderBy(desc(products.isFeatured), desc(products.createdAt), asc(products.id))
    .limit(Math.max(1, Math.min(24, limit)));
  return hydrateProducts(rows, db);
}

/**
 * Resolves variant public IDs to authoritative server-side product, pricing, and stock records.
 * Used by cart, quote, and checkout services — never trusts client prices or labels.
 */
export async function getAuthoritativeVariantsByPublicIds(publicIds: string[], db: DbExecutor = getDb()): Promise<Map<string, AuthoritativeVariant>> {
  const uniqueIds = [...new Set(publicIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();

  const rows = await db
    .select({
      id: productVariants.id,
      publicId: productVariants.publicId,
      productId: products.id,
      productPublicId: products.publicId,
      productSlug: products.slug,
      productName: products.name,
      productStatus: products.status,
      packStyle: products.packStyle,
      tint: products.tint,
      sku: productVariants.sku,
      label: productVariants.label,
      pricePaise: productVariants.pricePaise,
      salePricePaise: productVariants.salePricePaise,
      isActive: productVariants.isActive,
      onHand: inventory.onHand,
      reserved: inventory.reserved,
    })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
    .where(inArray(productVariants.publicId, uniqueIds));

  const productIds = [...new Set(rows.map((r) => r.productId))];
  const firstImages = new Map<number, string>();
  if (productIds.length > 0) {
    const imgRows = await db
      .select({ productId: productImages.productId, url: mediaAssets.secureUrl })
      .from(productImages)
      .innerJoin(mediaAssets, eq(productImages.assetId, mediaAssets.id))
      .where(inArray(productImages.productId, productIds))
      .orderBy(asc(productImages.sortOrder), asc(productImages.id));
    for (const img of imgRows) {
      if (!firstImages.has(img.productId)) firstImages.set(img.productId, img.url);
    }
  }

  const map = new Map<string, AuthoritativeVariant>();
  for (const r of rows) {
    const onHand = r.onHand ?? 0;
    const reserved = r.reserved ?? 0;
    const effective = r.salePricePaise !== null && r.salePricePaise < r.pricePaise ? r.salePricePaise : r.pricePaise;
    map.set(r.publicId, {
      id: r.id,
      publicId: r.publicId,
      productId: r.productId,
      productPublicId: r.productPublicId,
      productSlug: r.productSlug,
      productName: r.productName,
      productStatus: r.productStatus,
      packStyle: toPackStyle(r.packStyle),
      tint: r.tint,
      sku: r.sku,
      label: r.label,
      pricePaise: r.pricePaise,
      salePricePaise: r.salePricePaise,
      effectivePricePaise: effective,
      isActive: r.isActive,
      onHand,
      reserved,
      availableStock: Math.max(0, onHand - reserved),
      imageUrl: firstImages.get(r.productId) ?? null,
    });
  }
  return map;
}
