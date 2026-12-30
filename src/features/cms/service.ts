import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import {
  CMS_PAGES_CACHE_TAG,
  cmsPageCacheTag,
  cmsPageInputSchema,
  DEFAULT_ABOUT_PAGE,
  INITIAL_CMS_PAGES,
  parseCmsSectionsJson,
  type CmsPageDto,
  type CmsPageInput,
} from "@/features/cms/pages";
import { SITEMAP_CACHE_TAG } from "@/features/seo/sitemap-service";
import type { AuthenticatedAdmin } from "@/lib/auth/permissions";
import { classifyDbError, getDb, isDatabaseConfigured } from "@/lib/db";
import { adminUsers, cmsPages } from "@/lib/db/schema";
import { runWithTransaction, type FazccoDb } from "@/lib/db/tx";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type PublicCmsPageResult =
  | { status: "ok"; page: CmsPageDto }
  | { status: "not_published" }
  | { status: "unavailable" };

function mapRowToDto(row: {
  publicId: string;
  slug: string;
  kind: "editorial" | "legal" | "guide";
  eyebrow: string | null;
  title: string;
  intro: string | null;
  sectionsJson: string;
  seoTitle: string | null;
  seoDescription: string | null;
  isPublished: boolean;
  publishedAt: Date | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
  updatedByAdminName?: string | null;
}): CmsPageDto {
  return {
    publicId: row.publicId,
    slug: row.slug,
    kind: row.kind,
    eyebrow: row.eyebrow,
    title: row.title,
    intro: row.intro,
    sections: parseCmsSectionsJson(row.sectionsJson),
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    isPublished: row.isPublished,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    isSystem: row.isSystem,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedByAdminName: row.updatedByAdminName ?? null,
  };
}

export async function readPublishedCmsPageUncached(slug: string): Promise<PublicCmsPageResult> {
  if (!isDatabaseConfigured()) {
    return { status: "unavailable" };
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        publicId: cmsPages.publicId,
        slug: cmsPages.slug,
        kind: cmsPages.kind,
        eyebrow: cmsPages.eyebrow,
        title: cmsPages.title,
        intro: cmsPages.intro,
        sectionsJson: cmsPages.sectionsJson,
        seoTitle: cmsPages.seoTitle,
        seoDescription: cmsPages.seoDescription,
        isPublished: cmsPages.isPublished,
        publishedAt: cmsPages.publishedAt,
        isSystem: cmsPages.isSystem,
        createdAt: cmsPages.createdAt,
        updatedAt: cmsPages.updatedAt,
      })
      .from(cmsPages)
      .where(and(eq(cmsPages.slug, slug), eq(cmsPages.isPublished, true)))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return { status: "not_published" };
    }

    return { status: "ok", page: mapRowToDto(row) };
  } catch (err) {
    const kind = classifyDbError(err);
    console.warn(`[cms] Failed to read published page "${slug}" (${kind}).`);
    return { status: "unavailable" };
  }
}

export async function getPublishedCmsPageBySlug(slug: string): Promise<PublicCmsPageResult> {
  try {
    const cached = unstable_cache(
      () => readPublishedCmsPageUncached(slug),
      ["fazcco-cms-page", slug],
      {
        tags: [CMS_PAGES_CACHE_TAG, cmsPageCacheTag(slug)],
        revalidate: 300,
      },
    );
    return await cached();
  } catch {
    return readPublishedCmsPageUncached(slug);
  }
}

export function getFallbackAboutPage(): CmsPageDto {
  const now = new Date(0).toISOString();
  return {
    publicId: "DEFAULT_ABOUT",
    slug: DEFAULT_ABOUT_PAGE.slug,
    kind: DEFAULT_ABOUT_PAGE.kind,
    eyebrow: DEFAULT_ABOUT_PAGE.eyebrow,
    title: DEFAULT_ABOUT_PAGE.title,
    intro: DEFAULT_ABOUT_PAGE.intro,
    sections: DEFAULT_ABOUT_PAGE.sections,
    seoTitle: DEFAULT_ABOUT_PAGE.seoTitle,
    seoDescription: DEFAULT_ABOUT_PAGE.seoDescription,
    isPublished: true,
    publishedAt: now,
    isSystem: true,
    createdAt: now,
    updatedAt: now,
    updatedByAdminName: null,
  };
}

export function invalidateCmsPageCache(slugs: string[]) {
  try {
    revalidateTag(CMS_PAGES_CACHE_TAG, { expire: 0 });
    revalidateTag(SITEMAP_CACHE_TAG, { expire: 0 });
    for (const slug of new Set(slugs)) {
      revalidateTag(cmsPageCacheTag(slug), { expire: 0 });
      revalidatePath(`/${slug}`);
    }
    revalidatePath("/sitemap.xml");
  } catch {
    // No-op outside Next.js request context (e.g., unit tests)
  }
}

export async function listAdminCmsPages(): Promise<CmsPageDto[]> {
  const db = getDb();
  const rows = await db
    .select({
      publicId: cmsPages.publicId,
      slug: cmsPages.slug,
      kind: cmsPages.kind,
      eyebrow: cmsPages.eyebrow,
      title: cmsPages.title,
      intro: cmsPages.intro,
      sectionsJson: cmsPages.sectionsJson,
      seoTitle: cmsPages.seoTitle,
      seoDescription: cmsPages.seoDescription,
      isPublished: cmsPages.isPublished,
      publishedAt: cmsPages.publishedAt,
      isSystem: cmsPages.isSystem,
      createdAt: cmsPages.createdAt,
      updatedAt: cmsPages.updatedAt,
      updatedByAdminName: adminUsers.name,
    })
    .from(cmsPages)
    .leftJoin(adminUsers, eq(cmsPages.updatedByAdminId, adminUsers.id))
    .orderBy(desc(cmsPages.isSystem), desc(cmsPages.updatedAt));

  return rows.map(mapRowToDto);
}

export async function getAdminCmsPageByPublicId(publicId: string): Promise<CmsPageDto> {
  const db = getDb();
  const rows = await db
    .select({
      publicId: cmsPages.publicId,
      slug: cmsPages.slug,
      kind: cmsPages.kind,
      eyebrow: cmsPages.eyebrow,
      title: cmsPages.title,
      intro: cmsPages.intro,
      sectionsJson: cmsPages.sectionsJson,
      seoTitle: cmsPages.seoTitle,
      seoDescription: cmsPages.seoDescription,
      isPublished: cmsPages.isPublished,
      publishedAt: cmsPages.publishedAt,
      isSystem: cmsPages.isSystem,
      createdAt: cmsPages.createdAt,
      updatedAt: cmsPages.updatedAt,
      updatedByAdminName: adminUsers.name,
    })
    .from(cmsPages)
    .leftJoin(adminUsers, eq(cmsPages.updatedByAdminId, adminUsers.id))
    .where(eq(cmsPages.publicId, publicId))
    .limit(1);

  if (!rows[0]) {
    throw new NotFoundError("CMS page not found.");
  }

  return mapRowToDto(rows[0]);
}

export async function createAdminCmsPage(
  rawInput: CmsPageInput,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<CmsPageDto> {
  const validated = cmsPageInputSchema.parse(rawInput);
  const db = getDb();
  const publicId = ulid();
  const isPublished = validated.isPublished ?? false;
  const now = new Date();

  await runWithTransaction(db, async (tx) => {
    const existing = await tx
      .select({ id: cmsPages.id })
      .from(cmsPages)
      .where(eq(cmsPages.slug, validated.slug))
      .limit(1);

    if (existing[0]) {
      throw new ConflictError(`A page with slug "${validated.slug}" already exists.`);
    }

    await tx.insert(cmsPages).values({
      publicId,
      slug: validated.slug,
      kind: validated.kind,
      eyebrow: validated.eyebrow,
      title: validated.title,
      intro: validated.intro,
      sectionsJson: JSON.stringify(validated.sections),
      seoTitle: validated.seoTitle,
      seoDescription: validated.seoDescription,
      isPublished,
      publishedAt: isPublished ? now : null,
      isSystem: false,
      createdByAdminId: admin.id,
      updatedByAdminId: admin.id,
    });

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: admin.publicId,
      action: "cms.page.create",
      entityType: "cms_pages",
      entityId: publicId,
      metadata: {
        slug: validated.slug,
        kind: validated.kind,
        isPublished,
      },
      ip: meta.ip,
    });
  });

  invalidateCmsPageCache([validated.slug]);
  return getAdminCmsPageByPublicId(publicId);
}

export async function updateAdminCmsPage(
  publicId: string,
  rawInput: CmsPageInput,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<CmsPageDto> {
  const validated = cmsPageInputSchema.parse(rawInput);
  const db = getDb();
  let previousSlug = validated.slug;

  await runWithTransaction(db, async (tx) => {
    const existingRows = await tx
      .select({
        id: cmsPages.id,
        slug: cmsPages.slug,
        isSystem: cmsPages.isSystem,
        isPublished: cmsPages.isPublished,
        publishedAt: cmsPages.publishedAt,
      })
      .from(cmsPages)
      .where(eq(cmsPages.publicId, publicId))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError("CMS page not found.");
    }

    previousSlug = existing.slug;
    if (existing.isSystem && validated.slug !== existing.slug) {
      throw new ValidationError("Core system page slugs cannot be changed.");
    }

    if (validated.slug !== existing.slug) {
      const collision = await tx
        .select({ id: cmsPages.id })
        .from(cmsPages)
        .where(eq(cmsPages.slug, validated.slug))
        .limit(1);
      if (collision[0]) {
        throw new ConflictError(`A page with slug "${validated.slug}" already exists.`);
      }
    }

    const nextPublished = validated.isPublished ?? existing.isPublished;
    const nextPublishedAt = nextPublished
      ? existing.publishedAt ?? new Date()
      : null;

    await tx
      .update(cmsPages)
      .set({
        slug: validated.slug,
        kind: validated.kind,
        eyebrow: validated.eyebrow,
        title: validated.title,
        intro: validated.intro,
        sectionsJson: JSON.stringify(validated.sections),
        seoTitle: validated.seoTitle,
        seoDescription: validated.seoDescription,
        isPublished: nextPublished,
        publishedAt: nextPublishedAt,
        updatedByAdminId: admin.id,
      })
      .where(eq(cmsPages.id, existing.id));

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: admin.publicId,
      action: "cms.page.update",
      entityType: "cms_pages",
      entityId: publicId,
      metadata: {
        slug: validated.slug,
        isPublished: nextPublished,
      },
      ip: meta.ip,
    });
  });

  invalidateCmsPageCache([previousSlug, validated.slug]);
  return getAdminCmsPageByPublicId(publicId);
}

export async function setAdminCmsPagePublished(
  publicId: string,
  isPublished: boolean,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<CmsPageDto> {
  const db = getDb();
  let slug = "";

  await runWithTransaction(db, async (tx) => {
    const existingRows = await tx
      .select({
        id: cmsPages.id,
        slug: cmsPages.slug,
        publishedAt: cmsPages.publishedAt,
      })
      .from(cmsPages)
      .where(eq(cmsPages.publicId, publicId))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError("CMS page not found.");
    }

    slug = existing.slug;
    await tx
      .update(cmsPages)
      .set({
        isPublished,
        publishedAt: isPublished ? existing.publishedAt ?? new Date() : null,
        updatedByAdminId: admin.id,
      })
      .where(eq(cmsPages.id, existing.id));

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: admin.publicId,
      action: isPublished ? "cms.page.publish" : "cms.page.unpublish",
      entityType: "cms_pages",
      entityId: publicId,
      metadata: { slug, isPublished },
      ip: meta.ip,
    });
  });

  invalidateCmsPageCache([slug]);
  return getAdminCmsPageByPublicId(publicId);
}

export async function deleteAdminCmsPage(
  publicId: string,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<{ deleted: true; slug: string }> {
  const db = getDb();
  let slug = "";

  await runWithTransaction(db, async (tx) => {
    const existingRows = await tx
      .select({
        id: cmsPages.id,
        slug: cmsPages.slug,
        isSystem: cmsPages.isSystem,
      })
      .from(cmsPages)
      .where(eq(cmsPages.publicId, publicId))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError("CMS page not found.");
    }
    if (existing.isSystem) {
      throw new ValidationError("Core system pages cannot be deleted.");
    }

    slug = existing.slug;
    await tx.delete(cmsPages).where(eq(cmsPages.id, existing.id));

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: admin.publicId,
      action: "cms.page.delete",
      entityType: "cms_pages",
      entityId: publicId,
      metadata: { slug },
      ip: meta.ip,
    });
  });

  invalidateCmsPageCache([slug]);
  return { deleted: true, slug };
}

export async function seedInitialCmsPages(db: FazccoDb): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  let skipped = 0;

  await runWithTransaction(db, async (tx) => {
    for (const page of INITIAL_CMS_PAGES) {
      const existing = await tx
        .select({ id: cmsPages.id })
        .from(cmsPages)
        .where(eq(cmsPages.slug, page.slug))
        .limit(1);

      if (existing[0]) {
        skipped++;
        continue;
      }

      await tx.insert(cmsPages).values({
        publicId: ulid(),
        slug: page.slug,
        kind: page.kind,
        eyebrow: page.eyebrow,
        title: page.title,
        intro: page.intro,
        sectionsJson: JSON.stringify(page.sections),
        seoTitle: page.seoTitle,
        seoDescription: page.seoDescription,
        isPublished: page.isPublished,
        publishedAt: page.isPublished ? new Date() : null,
        isSystem: page.isSystem,
      });
      inserted++;
    }
  });

  return { inserted, skipped };
}
