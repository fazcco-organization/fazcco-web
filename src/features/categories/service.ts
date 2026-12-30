import "server-only";
import { and, asc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLog } from "@/features/admin/audit";
import { invalidateSitemapCache } from "@/features/seo/sitemap-service";
import { classifyDbError, getDb, isDuplicateKeyError, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import { categories, mediaAssets, productCategories } from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";
import { slugifyCategory } from "@/lib/validation/schemas";

export type AdminCategoryDto = {
  publicId: string;
  slug: string;
  name: string;
  description: string | null;
  imageAssetId: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  productCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type MediaPickerOption = {
  publicId: string;
  secureUrl: string;
  altText: string | null;
};

export type CategoryListResult = {
  items: AdminCategoryDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type CategoryActor = {
  adminPublicId: string;
  ip?: string | null;
};

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

async function resolveMediaAssetNumericId(
  assetPublicId: string | null | undefined,
  db: DbExecutor,
): Promise<number | null | undefined> {
  if (assetPublicId === undefined) return undefined;
  if (assetPublicId === null) return null;

  const query = db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(eq(mediaAssets.publicId, assetPublicId))
    .limit(1);

  const rows = await (typeof query.for === "function" ? query.for("update") : query);

  if (!rows[0]) {
    throw new ValidationError("Selected media asset was not found.");
  }
  return rows[0].id;
}

export async function listMediaPickerOptions(db: FazccoDb = getDb()): Promise<MediaPickerOption[]> {
  try {
    return await db
      .select({
        publicId: mediaAssets.publicId,
        secureUrl: mediaAssets.secureUrl,
        altText: mediaAssets.altText,
      })
      .from(mediaAssets)
      .orderBy(asc(mediaAssets.id))
      .limit(50);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Media library is temporarily unavailable.");
    }
    throw err;
  }
}

export async function listAdminCategories(
  opts: { q?: string; status?: "all" | "active" | "inactive"; page?: number; pageSize?: number } = {},
  db: FazccoDb = getDb(),
): Promise<CategoryListResult> {
  try {
    const pageSize = Math.max(1, Math.min(100, opts.pageSize ?? 25));
    const page = Math.max(1, opts.page ?? 1);
    const offset = (page - 1) * pageSize;

    const conditions: SQL[] = [];
    if (opts.status === "active") conditions.push(eq(categories.isActive, true));
    if (opts.status === "inactive") conditions.push(eq(categories.isActive, false));
    if (opts.q?.trim()) {
      const pattern = `%${escapeLike(opts.q.trim())}%`;
      const qCond = or(like(categories.name, pattern), like(categories.slug, pattern));
      if (qCond) conditions.push(qCond);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, rows] = await Promise.all([
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(categories)
        .where(whereClause),
      db
        .select({
          id: categories.id,
          publicId: categories.publicId,
          slug: categories.slug,
          name: categories.name,
          description: categories.description,
          imageAssetPublicId: mediaAssets.publicId,
          imageUrl: mediaAssets.secureUrl,
          sortOrder: categories.sortOrder,
          isActive: categories.isActive,
          seoTitle: categories.seoTitle,
          seoDescription: categories.seoDescription,
          createdAt: categories.createdAt,
          updatedAt: categories.updatedAt,
          productCount: sql<number>`COUNT(${productCategories.productId})`,
        })
        .from(categories)
        .leftJoin(mediaAssets, eq(categories.imageAssetId, mediaAssets.id))
        .leftJoin(productCategories, eq(productCategories.categoryId, categories.id))
        .where(whereClause)
        .groupBy(categories.id, mediaAssets.publicId, mediaAssets.secureUrl)
        .orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id))
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      items: rows.map((r) => ({
        publicId: r.publicId,
        slug: r.slug,
        name: r.name,
        description: r.description,
        imageAssetId: r.imageAssetPublicId ?? null,
        imageUrl: r.imageUrl ?? null,
        sortOrder: r.sortOrder,
        isActive: r.isActive,
        seoTitle: r.seoTitle,
        seoDescription: r.seoDescription,
        productCount: Number(r.productCount ?? 0),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      total,
      page,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Categories are temporarily unavailable.");
    }
    throw err;
  }
}

async function getCategoryDtoByPublicId(publicId: string, db: DbExecutor): Promise<AdminCategoryDto> {
  const rows = await db
    .select({
      id: categories.id,
      publicId: categories.publicId,
      slug: categories.slug,
      name: categories.name,
      description: categories.description,
      imageAssetPublicId: mediaAssets.publicId,
      imageUrl: mediaAssets.secureUrl,
      sortOrder: categories.sortOrder,
      isActive: categories.isActive,
      seoTitle: categories.seoTitle,
      seoDescription: categories.seoDescription,
      createdAt: categories.createdAt,
      updatedAt: categories.updatedAt,
      productCount: sql<number>`COUNT(${productCategories.productId})`,
    })
    .from(categories)
    .leftJoin(mediaAssets, eq(categories.imageAssetId, mediaAssets.id))
    .leftJoin(productCategories, eq(productCategories.categoryId, categories.id))
    .where(eq(categories.publicId, publicId))
    .groupBy(categories.id, mediaAssets.publicId, mediaAssets.secureUrl)
    .limit(1);

  const r = rows[0];
  if (!r) throw new NotFoundError("Category not found.");

  return {
    publicId: r.publicId,
    slug: r.slug,
    name: r.name,
    description: r.description,
    imageAssetId: r.imageAssetPublicId ?? null,
    imageUrl: r.imageUrl ?? null,
    sortOrder: r.sortOrder,
    isActive: r.isActive,
    seoTitle: r.seoTitle,
    seoDescription: r.seoDescription,
    productCount: Number(r.productCount ?? 0),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export async function createCategory(
  input: {
    name: string;
    slug?: string;
    description?: string | null;
    imageAssetId?: string | null;
    sortOrder?: number;
    isActive?: boolean;
    seoTitle?: string | null;
    seoDescription?: string | null;
  },
  actor: CategoryActor,
  db: FazccoDb = getDb(),
): Promise<AdminCategoryDto> {
  const slug = input.slug?.trim() || slugifyCategory(input.name);
  if (!slug) {
    throw new ValidationError("A valid URL slug could not be generated from this name.");
  }

  const publicId = ulid();

  try {
    await withTransaction(async (tx) => {
      const resolvedImageId = await resolveMediaAssetNumericId(input.imageAssetId, tx);

      await tx.insert(categories).values({
        publicId,
        slug,
        name: input.name.trim(),
        description: input.description ?? null,
        imageAssetId: resolvedImageId ?? null,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
        seoTitle: input.seoTitle ?? null,
        seoDescription: input.seoDescription ?? null,
      });

      await recordAdminAuditLog(
        {
          adminPublicId: actor.adminPublicId,
          action: "category.create",
          entityType: "category",
          entityId: publicId,
          metadata: { slug, name: input.name.trim(), isActive: input.isActive ?? true },
          ip: actor.ip,
        },
        tx as unknown as FazccoDb,
      );
    }, db);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("A category with this slug already exists.");
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Categories are temporarily unavailable.");
    }
    throw err;
  }

  invalidateSitemapCache();
  return getCategoryDtoByPublicId(publicId, db);
}

export async function updateCategory(
  publicId: string,
  input: {
    name?: string;
    slug?: string;
    description?: string | null;
    imageAssetId?: string | null;
    sortOrder?: number;
    isActive?: boolean;
    seoTitle?: string | null;
    seoDescription?: string | null;
  },
  actor: CategoryActor,
  db: FazccoDb = getDb(),
): Promise<AdminCategoryDto> {
  let existingSlug = "";
  let existingIsActive = true;
  let nextSlug: string | undefined;

  try {
    await withTransaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(categories)
        .where(eq(categories.publicId, publicId))
        .limit(1);

      const existing = existingRows[0];
      if (!existing) {
        throw new NotFoundError("Category not found.");
      }
      existingSlug = existing.slug;
      existingIsActive = existing.isActive;

      const resolvedImageId = await resolveMediaAssetNumericId(input.imageAssetId, tx);

      const updates: Partial<typeof categories.$inferInsert> = {};
      if (input.name !== undefined) updates.name = input.name.trim();
      if (input.slug !== undefined) {
        updates.slug = input.slug.trim();
        nextSlug = updates.slug;
      }
      if (input.description !== undefined) updates.description = input.description;
      if (resolvedImageId !== undefined) updates.imageAssetId = resolvedImageId;
      if (input.sortOrder !== undefined) updates.sortOrder = input.sortOrder;
      if (input.isActive !== undefined) updates.isActive = input.isActive;
      if (input.seoTitle !== undefined) updates.seoTitle = input.seoTitle;
      if (input.seoDescription !== undefined) updates.seoDescription = input.seoDescription;

      if (Object.keys(updates).length > 0) {
        await tx.update(categories).set(updates).where(eq(categories.id, existing.id));
      }

      const statusChanged = input.isActive !== undefined && input.isActive !== existingIsActive;
      await recordAdminAuditLog(
        {
          adminPublicId: actor.adminPublicId,
          action: statusChanged ? "category.status_change" : "category.update",
          entityType: "category",
          entityId: publicId,
          metadata: {
            slug: nextSlug ?? existingSlug,
            ...(statusChanged ? { fromActive: existingIsActive, toActive: input.isActive } : {}),
          },
          ip: actor.ip,
        },
        tx as unknown as FazccoDb,
      );
    }, db);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("A category with this slug already exists.");
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Categories are temporarily unavailable.");
    }
    throw err;
  }

  invalidateSitemapCache();
  return getCategoryDtoByPublicId(publicId, db);
}

/**
 * Safely deletes a category ONLY if no products reference it.
 * Categories linked to products must be deactivated instead so product relationships are never lost.
 */
export async function deleteCategory(
  publicId: string,
  actor: CategoryActor,
  db: FazccoDb = getDb(),
): Promise<{ deletedPublicId: string }> {
  try {
    const deleted = await withTransaction(async (tx) => {
      const rows = await tx
        .select({ id: categories.id, slug: categories.slug, name: categories.name })
        .from(categories)
        .where(eq(categories.publicId, publicId))
        .limit(1);

      const category = rows[0];
      if (!category) {
        throw new NotFoundError("Category not found.");
      }

      const refRows = await tx
        .select({ count: sql<number>`COUNT(*)` })
        .from(productCategories)
        .where(eq(productCategories.categoryId, category.id));

      const productCount = Number(refRows[0]?.count ?? 0);
      if (productCount > 0) {
        throw new ConflictError(
          `Cannot delete "${category.name}" because it is linked to ${productCount} product(s). Deactivate it instead.`,
        );
      }

      await tx.delete(categories).where(eq(categories.id, category.id));
      return category;
    }, db);

    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "category.delete",
        entityType: "category",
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
      throw new DatabaseUnavailableError("Categories are temporarily unavailable.");
    }
    throw err;
  }
}

export async function reorderCategories(
  items: { publicId: string; sortOrder: number }[],
  actor: CategoryActor,
  db: FazccoDb = getDb(),
): Promise<void> {
  const uniqueIds = Array.from(new Set(items.map((i) => i.publicId)));

  try {
    await withTransaction(async (tx) => {
      const existing = await tx
        .select({ id: categories.id, publicId: categories.publicId })
        .from(categories)
        .where(inArray(categories.publicId, uniqueIds));

      const idMap = new Map(existing.map((r) => [r.publicId, r.id]));
      if (idMap.size !== uniqueIds.length) {
        throw new NotFoundError("One or more categories could not be found.");
      }

      for (const item of items) {
        const numericId = idMap.get(item.publicId)!;
        await tx.update(categories).set({ sortOrder: item.sortOrder }).where(eq(categories.id, numericId));
      }
    }, db);

    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "category.reorder",
        entityType: "category",
        metadata: { count: items.length },
        ip: actor.ip,
      },
      db,
    );
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Categories are temporarily unavailable.");
    }
    throw err;
  }
}
