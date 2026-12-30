import "server-only";
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLog } from "@/features/admin/audit";
import { invalidateSitemapCache } from "@/features/seo/sitemap-service";
import { classifyDbError, getDb, isDuplicateKeyError, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import {
  categories,
  inventory,
  inventoryMovements,
  inventoryReservations,
  mediaAssets,
  orderItems,
  productCategories,
  productImages,
  products,
  productVariants,
} from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";
import { slugifyCategory } from "@/lib/validation/schemas";
import {
  parseProductFaqsJson,
  parseProductHowToUseJson,
  parseProductIngredientsJson,
  type ProductFaqItem,
} from "./supplementary";
import type { PackStyle } from "./types";

export type ProductStatus = "draft" | "active" | "archived";

export type AdminProductVariantDto = {
  publicId: string;
  sku: string;
  label: string;
  pricePaise: number;
  salePricePaise: number | null;
  sortOrder: number;
  isActive: boolean;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
};

export type AdminProductCategoryRef = {
  publicId: string;
  slug: string;
  name: string;
  isPrimary: boolean;
};

export type AdminProductImageDto = {
  assetId: string;
  url: string;
  altText: string | null;
  sortOrder: number;
};

export type AdminProductListItem = {
  publicId: string;
  slug: string;
  name: string;
  stepLabel: string;
  status: ProductStatus;
  isFeatured: boolean;
  packStyle: PackStyle;
  tint: string;
  primaryCategoryName: string | null;
  variantCount: number;
  activeVariantCount: number;
  minEffectivePricePaise: number | null;
  maxEffectivePricePaise: number | null;
  totalAvailableStock: number;
  imageUrl: string | null;
  updatedAt: Date;
};

export type AdminProductDetailDto = {
  publicId: string;
  slug: string;
  name: string;
  stepLabel: string;
  description: string;
  status: ProductStatus;
  isFeatured: boolean;
  packStyle: PackStyle;
  tint: string;
  seoTitle: string | null;
  seoDescription: string | null;
  ingredients: string[];
  howToUse: string[];
  additionalInfo: string | null;
  faqs: ProductFaqItem[];
  categories: AdminProductCategoryRef[];
  variants: AdminProductVariantDto[];
  images: AdminProductImageDto[];
  canDelete: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type AdminProductListResult = {
  items: AdminProductListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type ProductActor = {
  adminPublicId: string;
  ip?: string | null;
};

export type VariantInput = {
  publicId?: string;
  label: string;
  sku: string;
  pricePaise: number;
  salePricePaise?: number | null;
  sortOrder?: number;
  isActive?: boolean;
};

export type ProductImageInput = {
  assetId: string;
  altText?: string | null;
  sortOrder?: number;
};

export type CreateProductInput = {
  name: string;
  slug?: string;
  stepLabel?: string;
  description: string;
  status?: ProductStatus;
  isFeatured?: boolean;
  packStyle?: PackStyle;
  tint?: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ingredients?: string[] | null;
  howToUse?: string[] | null;
  additionalInfo?: string | null;
  faqs?: ProductFaqItem[] | null;
  categoryIds?: string[];
  primaryCategoryId?: string | null;
  variants: VariantInput[];
  images?: ProductImageInput[];
};

export type UpdateProductInput = {
  name?: string;
  slug?: string;
  stepLabel?: string;
  description?: string;
  status?: ProductStatus;
  isFeatured?: boolean;
  packStyle?: PackStyle;
  tint?: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ingredients?: string[] | null;
  howToUse?: string[] | null;
  additionalInfo?: string | null;
  faqs?: ProductFaqItem[] | null;
  categoryIds?: string[];
  primaryCategoryId?: string | null;
  variants?: VariantInput[];
  images?: ProductImageInput[];
};

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

async function resolveCategoryMap(
  categoryPublicIds: string[],
  db: DbExecutor,
): Promise<Map<string, number>> {
  const unique = Array.from(new Set(categoryPublicIds));
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: categories.id, publicId: categories.publicId })
    .from(categories)
    .where(inArray(categories.publicId, unique));

  const map = new Map(rows.map((r) => [r.publicId, r.id]));
  if (map.size !== unique.length) {
    throw new ValidationError("One or more selected categories do not exist.");
  }
  return map;
}

async function resolveMediaAssetMap(
  assetPublicIds: string[],
  db: DbExecutor,
): Promise<Map<string, number>> {
  const unique = Array.from(new Set(assetPublicIds));
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: mediaAssets.id, publicId: mediaAssets.publicId })
    .from(mediaAssets)
    .where(inArray(mediaAssets.publicId, unique));

  const map = new Map(rows.map((r) => [r.publicId, r.id]));
  if (map.size !== unique.length) {
    throw new ValidationError("One or more selected media assets do not exist.");
  }
  return map;
}

async function hasVariantHistory(variantIds: number[], db: DbExecutor): Promise<boolean> {
  if (variantIds.length === 0) return false;
  const [ordRows, resRows, movRows] = await Promise.all([
    db.select({ count: sql<number>`COUNT(*)` }).from(orderItems).where(inArray(orderItems.variantId, variantIds)),
    db
      .select({ count: sql<number>`COUNT(*)` })
      .from(inventoryReservations)
      .where(inArray(inventoryReservations.variantId, variantIds)),
    db
      .select({ count: sql<number>`COUNT(*)` })
      .from(inventoryMovements)
      .where(inArray(inventoryMovements.variantId, variantIds)),
  ]);
  return (
    Number(ordRows[0]?.count ?? 0) > 0 ||
    Number(resRows[0]?.count ?? 0) > 0 ||
    Number(movRows[0]?.count ?? 0) > 0
  );
}

async function hasProductHistory(productId: number, variantIds: number[], db: DbExecutor): Promise<boolean> {
  const [prodOrderRows, variantHist] = await Promise.all([
    db.select({ count: sql<number>`COUNT(*)` }).from(orderItems).where(eq(orderItems.productId, productId)),
    hasVariantHistory(variantIds, db),
  ]);
  return Number(prodOrderRows[0]?.count ?? 0) > 0 || variantHist;
}

export async function listAdminCategoryOptions(
  db: FazccoDb = getDb(),
): Promise<{ publicId: string; name: string; slug: string; isActive: boolean }[]> {
  try {
    return await db
      .select({
        publicId: categories.publicId,
        name: categories.name,
        slug: categories.slug,
        isActive: categories.isActive,
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.name));
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Categories are temporarily unavailable.");
    }
    throw err;
  }
}

export async function listAdminProducts(
  opts: { q?: string; status?: "all" | ProductStatus; category?: string; page?: number; pageSize?: number } = {},
  db: FazccoDb = getDb(),
): Promise<AdminProductListResult> {
  try {
    const pageSize = Math.max(1, Math.min(100, opts.pageSize ?? 25));
    const page = Math.max(1, opts.page ?? 1);
    const offset = (page - 1) * pageSize;

    const conditions: SQL[] = [];
    if (opts.status && opts.status !== "all") {
      conditions.push(eq(products.status, opts.status));
    }
    if (opts.q?.trim()) {
      const pattern = `%${escapeLike(opts.q.trim())}%`;
      const skuSubquery = db
        .select({ productId: productVariants.productId })
        .from(productVariants)
        .where(like(productVariants.sku, pattern));
      const qCond = or(
        like(products.name, pattern),
        like(products.slug, pattern),
        inArray(products.id, skuSubquery),
      );
      if (qCond) conditions.push(qCond);
    }
    if (opts.category?.trim()) {
      const catSubquery = db
        .select({ productId: productCategories.productId })
        .from(productCategories)
        .innerJoin(categories, eq(productCategories.categoryId, categories.id))
        .where(eq(categories.publicId, opts.category.trim()));
      conditions.push(inArray(products.id, catSubquery));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, productRows] = await Promise.all([
      db.select({ count: sql<number>`COUNT(*)` }).from(products).where(whereClause),
      db
        .select()
        .from(products)
        .where(whereClause)
        .orderBy(desc(products.updatedAt), desc(products.id))
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    if (productRows.length === 0) {
      return { items: [], total, page, pageSize, totalPages };
    }

    const productIds = productRows.map((p) => p.id);

    const [variantRows, catRows, imageRows] = await Promise.all([
      db
        .select({
          productId: productVariants.productId,
          pricePaise: productVariants.pricePaise,
          salePricePaise: productVariants.salePricePaise,
          isActive: productVariants.isActive,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
        })
        .from(productVariants)
        .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
        .where(inArray(productVariants.productId, productIds)),
      db
        .select({
          productId: productCategories.productId,
          name: categories.name,
          isPrimary: productCategories.isPrimary,
        })
        .from(productCategories)
        .innerJoin(categories, eq(productCategories.categoryId, categories.id))
        .where(inArray(productCategories.productId, productIds))
        .orderBy(desc(productCategories.isPrimary), asc(categories.sortOrder)),
      db
        .select({
          productId: productImages.productId,
          url: mediaAssets.secureUrl,
        })
        .from(productImages)
        .innerJoin(mediaAssets, eq(productImages.assetId, mediaAssets.id))
        .where(inArray(productImages.productId, productIds))
        .orderBy(asc(productImages.sortOrder), asc(productImages.id)),
    ]);

    const primaryCatMap = new Map<number, string>();
    for (const c of catRows) {
      if (!primaryCatMap.has(c.productId)) {
        primaryCatMap.set(c.productId, c.name);
      }
    }

    const firstImgMap = new Map<number, string>();
    for (const img of imageRows) {
      if (!firstImgMap.has(img.productId)) {
        firstImgMap.set(img.productId, img.url);
      }
    }

    const variantAgg = new Map<
      number,
      { count: number; activeCount: number; minPrice: number | null; maxPrice: number | null; totalAvail: number }
    >();
    for (const v of variantRows) {
      const entry = variantAgg.get(v.productId) ?? {
        count: 0,
        activeCount: 0,
        minPrice: null,
        maxPrice: null,
        totalAvail: 0,
      };
      entry.count += 1;
      if (v.isActive) {
        entry.activeCount += 1;
        const effective = v.salePricePaise ?? v.pricePaise;
        entry.minPrice = entry.minPrice === null ? effective : Math.min(entry.minPrice, effective);
        entry.maxPrice = entry.maxPrice === null ? effective : Math.max(entry.maxPrice, effective);
        entry.totalAvail += Math.max(0, (v.onHand ?? 0) - (v.reserved ?? 0));
      }
      variantAgg.set(v.productId, entry);
    }

    return {
      items: productRows.map((p) => {
        const agg = variantAgg.get(p.id);
        return {
          publicId: p.publicId,
          slug: p.slug,
          name: p.name,
          stepLabel: p.stepLabel,
          status: p.status,
          isFeatured: p.isFeatured,
          packStyle: p.packStyle as PackStyle,
          tint: p.tint,
          primaryCategoryName: primaryCatMap.get(p.id) ?? null,
          variantCount: agg?.count ?? 0,
          activeVariantCount: agg?.activeCount ?? 0,
          minEffectivePricePaise: agg?.minPrice ?? null,
          maxEffectivePricePaise: agg?.maxPrice ?? null,
          totalAvailableStock: agg?.totalAvail ?? 0,
          imageUrl: firstImgMap.get(p.id) ?? null,
          updatedAt: p.updatedAt,
        };
      }),
      total,
      page,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Products are temporarily unavailable.");
    }
    throw err;
  }
}

export async function getAdminProductDetail(
  publicId: string,
  db: DbExecutor = getDb(),
): Promise<AdminProductDetailDto> {
  try {
    const productRows = await db.select().from(products).where(eq(products.publicId, publicId)).limit(1);
    const p = productRows[0];
    if (!p) throw new NotFoundError("Product not found.");

    const [catRows, variantRows, imageRows] = await Promise.all([
      db
        .select({
          publicId: categories.publicId,
          slug: categories.slug,
          name: categories.name,
          isPrimary: productCategories.isPrimary,
        })
        .from(productCategories)
        .innerJoin(categories, eq(productCategories.categoryId, categories.id))
        .where(eq(productCategories.productId, p.id))
        .orderBy(desc(productCategories.isPrimary), asc(categories.sortOrder)),
      db
        .select({
          id: productVariants.id,
          publicId: productVariants.publicId,
          sku: productVariants.sku,
          label: productVariants.label,
          pricePaise: productVariants.pricePaise,
          salePricePaise: productVariants.salePricePaise,
          sortOrder: productVariants.sortOrder,
          isActive: productVariants.isActive,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
          lowStockThreshold: inventory.lowStockThreshold,
        })
        .from(productVariants)
        .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
        .where(eq(productVariants.productId, p.id))
        .orderBy(asc(productVariants.sortOrder), asc(productVariants.id)),
      db
        .select({
          assetId: mediaAssets.publicId,
          url: mediaAssets.secureUrl,
          altText: productImages.altText,
          sortOrder: productImages.sortOrder,
        })
        .from(productImages)
        .innerJoin(mediaAssets, eq(productImages.assetId, mediaAssets.id))
        .where(eq(productImages.productId, p.id))
        .orderBy(asc(productImages.sortOrder), asc(productImages.id)),
    ]);

    const variantIds = variantRows.map((v) => v.id);
    const hasHist = await hasProductHistory(p.id, variantIds, db);

    return {
      publicId: p.publicId,
      slug: p.slug,
      name: p.name,
      stepLabel: p.stepLabel,
      description: p.description,
      status: p.status,
      isFeatured: p.isFeatured,
      packStyle: p.packStyle as PackStyle,
      tint: p.tint,
      seoTitle: p.seoTitle,
      seoDescription: p.seoDescription,
      ingredients: parseProductIngredientsJson(p.ingredientsJson),
      howToUse: parseProductHowToUseJson(p.howToUseJson),
      additionalInfo: p.additionalInfo ?? null,
      faqs: parseProductFaqsJson(p.faqsJson),
      categories: catRows,
      variants: variantRows.map((v) => {
        const onHand = v.onHand ?? 0;
        const reserved = v.reserved ?? 0;
        return {
          publicId: v.publicId,
          sku: v.sku,
          label: v.label,
          pricePaise: v.pricePaise,
          salePricePaise: v.salePricePaise ?? null,
          sortOrder: v.sortOrder,
          isActive: v.isActive,
          onHand,
          reserved,
          available: Math.max(0, onHand - reserved),
          lowStockThreshold: v.lowStockThreshold ?? 5,
        };
      }),
      images: imageRows,
      canDelete: !hasHist,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Products are temporarily unavailable.");
    }
    throw err;
  }
}

export async function createAdminProduct(
  input: CreateProductInput,
  actor: ProductActor,
  db: FazccoDb = getDb(),
): Promise<AdminProductDetailDto> {
  const slug = input.slug?.trim() || slugifyCategory(input.name);
  if (!slug) {
    throw new ValidationError("A valid URL slug could not be generated from this name.");
  }

  const productPublicId = ulid();
  const categoryIds = Array.from(new Set(input.categoryIds ?? []));
  const images = input.images ?? [];

  try {
    await withTransaction(async (tx) => {
      const catMap = await resolveCategoryMap(categoryIds, tx);
      const assetMap = await resolveMediaAssetMap(
        images.map((i) => i.assetId),
        tx,
      );

      const inserted = await tx
        .insert(products)
        .values({
          publicId: productPublicId,
          slug,
          name: input.name.trim(),
          stepLabel: (input.stepLabel ?? "Skincare").trim(),
          description: input.description.trim(),
          status: input.status ?? "draft",
          isFeatured: input.isFeatured ?? false,
          packStyle: input.packStyle ?? "jar",
          tint: input.tint ?? "#e5d6bb",
          seoTitle: input.seoTitle ?? null,
          seoDescription: input.seoDescription ?? null,
          ingredientsJson:
            input.ingredients && input.ingredients.length > 0
              ? JSON.stringify(input.ingredients)
              : null,
          howToUseJson:
            input.howToUse && input.howToUse.length > 0
              ? JSON.stringify(input.howToUse)
              : null,
          additionalInfo: input.additionalInfo ?? null,
          faqsJson:
            input.faqs && input.faqs.length > 0
              ? JSON.stringify(input.faqs)
              : null,
        })
        .$returningId();

      const productId = inserted[0]!.id;

      if (categoryIds.length > 0) {
        const primaryKey =
          input.primaryCategoryId && catMap.has(input.primaryCategoryId) ? input.primaryCategoryId : categoryIds[0]!;
        await tx.insert(productCategories).values(
          categoryIds.map((catPubId) => ({
            productId,
            categoryId: catMap.get(catPubId)!,
            isPrimary: catPubId === primaryKey,
          })),
        );
      }

      for (let i = 0; i < input.variants.length; i++) {
        const v = input.variants[i]!;
        const vInserted = await tx
          .insert(productVariants)
          .values({
            publicId: ulid(),
            productId,
            sku: v.sku.trim(),
            label: v.label.trim(),
            pricePaise: v.pricePaise,
            salePricePaise: v.salePricePaise ?? null,
            sortOrder: v.sortOrder ?? i,
            isActive: v.isActive ?? true,
          })
          .$returningId();

        await tx.insert(inventory).values({
          variantId: vInserted[0]!.id,
          onHand: 0,
          reserved: 0,
          lowStockThreshold: 5,
        });
      }

      if (images.length > 0) {
        await tx.insert(productImages).values(
          images.map((img, idx) => ({
            productId,
            assetId: assetMap.get(img.assetId)!,
            sortOrder: img.sortOrder ?? idx,
            altText: img.altText ?? null,
          })),
        );
      }
    }, db);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("A product with this slug or a variant with this SKU already exists.");
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Products are temporarily unavailable.");
    }
    throw err;
  }

  await recordAdminAuditLog(
    {
      adminPublicId: actor.adminPublicId,
      action: "product.create",
      entityType: "product",
      entityId: productPublicId,
      metadata: { slug, name: input.name.trim(), status: input.status ?? "draft", variantCount: input.variants.length },
      ip: actor.ip,
    },
    db,
  );

  invalidateSitemapCache();
  return getAdminProductDetail(productPublicId, db);
}

export async function updateAdminProduct(
  publicId: string,
  input: UpdateProductInput,
  actor: ProductActor,
  db: FazccoDb = getDb(),
): Promise<AdminProductDetailDto> {
  let prevStatus: ProductStatus = "draft";
  let nextSlug = "";

  try {
    await withTransaction(async (tx) => {
      const existingRows = await tx.select().from(products).where(eq(products.publicId, publicId)).limit(1);
      const existing = existingRows[0];
      if (!existing) throw new NotFoundError("Product not found.");

      prevStatus = existing.status;
      const finalStatus = input.status ?? existing.status;
      nextSlug = input.slug?.trim() ?? existing.slug;

      const existingVariants = await tx
        .select()
        .from(productVariants)
        .where(eq(productVariants.productId, existing.id));

      const existingCategories = await tx
        .select({ categoryId: productCategories.categoryId })
        .from(productCategories)
        .where(eq(productCategories.productId, existing.id));

      const finalCategoryCount =
        input.categoryIds !== undefined ? new Set(input.categoryIds).size : existingCategories.length;
      const finalHasActiveVariant =
        input.variants !== undefined
          ? input.variants.some((v) => v.isActive ?? true)
          : existingVariants.some((v) => v.isActive);

      if (finalStatus === "active") {
        if (!finalHasActiveVariant) {
          throw new ValidationError("An active product must have at least one active variant.");
        }
        if (finalCategoryCount === 0) {
          throw new ValidationError("Assign at least one category before publishing a product as active.");
        }
      }

      const productUpdates: Partial<typeof products.$inferInsert> = {};
      if (input.name !== undefined) productUpdates.name = input.name.trim();
      if (input.slug !== undefined) productUpdates.slug = input.slug.trim();
      if (input.stepLabel !== undefined) productUpdates.stepLabel = input.stepLabel.trim();
      if (input.description !== undefined) productUpdates.description = input.description.trim();
      if (input.status !== undefined) productUpdates.status = input.status;
      if (input.isFeatured !== undefined) productUpdates.isFeatured = input.isFeatured;
      if (input.packStyle !== undefined) productUpdates.packStyle = input.packStyle;
      if (input.tint !== undefined) productUpdates.tint = input.tint;
      if (input.seoTitle !== undefined) productUpdates.seoTitle = input.seoTitle;
      if (input.seoDescription !== undefined) productUpdates.seoDescription = input.seoDescription;
      if (input.ingredients !== undefined) {
        productUpdates.ingredientsJson =
          input.ingredients && input.ingredients.length > 0
            ? JSON.stringify(input.ingredients)
            : null;
      }
      if (input.howToUse !== undefined) {
        productUpdates.howToUseJson =
          input.howToUse && input.howToUse.length > 0
            ? JSON.stringify(input.howToUse)
            : null;
      }
      if (input.additionalInfo !== undefined) {
        productUpdates.additionalInfo = input.additionalInfo ?? null;
      }
      if (input.faqs !== undefined) {
        productUpdates.faqsJson =
          input.faqs && input.faqs.length > 0
            ? JSON.stringify(input.faqs)
            : null;
      }

      if (Object.keys(productUpdates).length > 0) {
        await tx.update(products).set(productUpdates).where(eq(products.id, existing.id));
      }

      if (input.categoryIds !== undefined) {
        const categoryIds = Array.from(new Set(input.categoryIds));
        const catMap = await resolveCategoryMap(categoryIds, tx);
        await tx.delete(productCategories).where(eq(productCategories.productId, existing.id));
        if (categoryIds.length > 0) {
          const primaryKey =
            input.primaryCategoryId && catMap.has(input.primaryCategoryId) ? input.primaryCategoryId : categoryIds[0]!;
          await tx.insert(productCategories).values(
            categoryIds.map((catPubId) => ({
              productId: existing.id,
              categoryId: catMap.get(catPubId)!,
              isPrimary: catPubId === primaryKey,
            })),
          );
        }
      }

      if (input.variants !== undefined) {
        const existingByPubId = new Map(existingVariants.map((v) => [v.publicId, v]));
        const incomingPubIds = new Set(input.variants.map((v) => v.publicId).filter(Boolean) as string[]);

        const removedVariants = existingVariants.filter((v) => !incomingPubIds.has(v.publicId));
        if (removedVariants.length > 0) {
          const removedIds = removedVariants.map((v) => v.id);
          if (await hasVariantHistory(removedIds, tx)) {
            throw new ConflictError(
              "One or more removed variants have order or inventory history and cannot be deleted. Mark them inactive instead.",
            );
          }
          await tx.delete(productVariants).where(inArray(productVariants.id, removedIds));
        }

        for (let i = 0; i < input.variants.length; i++) {
          const v = input.variants[i]!;
          if (v.publicId && existingByPubId.has(v.publicId)) {
            const match = existingByPubId.get(v.publicId)!;
            await tx
              .update(productVariants)
              .set({
                sku: v.sku.trim(),
                label: v.label.trim(),
                pricePaise: v.pricePaise,
                salePricePaise: v.salePricePaise ?? null,
                sortOrder: v.sortOrder ?? i,
                isActive: v.isActive ?? true,
              })
              .where(eq(productVariants.id, match.id));
          } else {
            const insertedVar = await tx
              .insert(productVariants)
              .values({
                publicId: ulid(),
                productId: existing.id,
                sku: v.sku.trim(),
                label: v.label.trim(),
                pricePaise: v.pricePaise,
                salePricePaise: v.salePricePaise ?? null,
                sortOrder: v.sortOrder ?? i,
                isActive: v.isActive ?? true,
              })
              .$returningId();

            await tx.insert(inventory).values({
              variantId: insertedVar[0]!.id,
              onHand: 0,
              reserved: 0,
              lowStockThreshold: 5,
            });
          }
        }
      }

      if (input.images !== undefined) {
        const assetMap = await resolveMediaAssetMap(
          input.images.map((i) => i.assetId),
          tx,
        );
        await tx.delete(productImages).where(eq(productImages.productId, existing.id));
        if (input.images.length > 0) {
          await tx.insert(productImages).values(
            input.images.map((img, idx) => ({
              productId: existing.id,
              assetId: assetMap.get(img.assetId)!,
              sortOrder: img.sortOrder ?? idx,
              altText: img.altText ?? null,
            })),
          );
        }
      }
    }, db);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("A product with this slug or a variant with this SKU already exists.");
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Products are temporarily unavailable.");
    }
    throw err;
  }

  const statusChanged = input.status !== undefined && input.status !== prevStatus;
  await recordAdminAuditLog(
    {
      adminPublicId: actor.adminPublicId,
      action: statusChanged ? "product.status_change" : "product.update",
      entityType: "product",
      entityId: publicId,
      metadata: {
        slug: nextSlug,
        ...(statusChanged ? { fromStatus: prevStatus, toStatus: input.status } : {}),
      },
      ip: actor.ip,
    },
    db,
  );

  invalidateSitemapCache();
  return getAdminProductDetail(publicId, db);
}

/**
 * Hard-deletes a product ONLY if neither it nor any of its variants have order or inventory history.
 * Otherwise throws ConflictError directing the admin to archive the product instead.
 */
export async function deleteAdminProduct(
  publicId: string,
  actor: ProductActor,
  db: FazccoDb = getDb(),
): Promise<{ deletedPublicId: string }> {
  try {
    const deleted = await withTransaction(async (tx) => {
      const rows = await tx
        .select({ id: products.id, slug: products.slug, name: products.name })
        .from(products)
        .where(eq(products.publicId, publicId))
        .limit(1);

      const product = rows[0];
      if (!product) throw new NotFoundError("Product not found.");

      const variants = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(eq(productVariants.productId, product.id));

      if (await hasProductHistory(product.id, variants.map((v) => v.id), tx)) {
        throw new ConflictError(
          `Cannot delete "${product.name}" because it has order or inventory history. Archive it instead.`,
        );
      }

      await tx.delete(products).where(eq(products.id, product.id));
      return product;
    }, db);

    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "product.delete",
        entityType: "product",
        entityId: publicId,
        metadata: { slug: deleted.slug, name: deleted.name },
        ip: actor.ip,
      },
      db,
    );

    invalidateSitemapCache();
    return { deletedPublicId: publicId };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Products are temporarily unavailable.");
    }
    throw err;
  }
}
