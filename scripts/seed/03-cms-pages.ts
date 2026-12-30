import { eq } from "drizzle-orm";
import { INITIAL_CMS_PAGES } from "../../src/features/cms/pages";
import { cmsPages } from "../../src/lib/db/schema";
import { runWithTransaction, type FazccoDb } from "../../src/lib/db/tx";
import { ulid } from "../../src/lib/ulid";

export type CmsSeedSummary = {
  pagesInserted: number;
  pagesSkipped: number;
};

/**
 * Idempotently seeds initial CMS pages (`about` as published, legal pages as draft templates).
 * Never overwrites existing admin-edited pages.
 */
export async function seedCmsPages(db: FazccoDb): Promise<CmsSeedSummary> {
  const summary: CmsSeedSummary = { pagesInserted: 0, pagesSkipped: 0 };

  await runWithTransaction(db, async (tx) => {
    for (const page of INITIAL_CMS_PAGES) {
      const existing = await tx
        .select({ id: cmsPages.id })
        .from(cmsPages)
        .where(eq(cmsPages.slug, page.slug))
        .limit(1);

      if (existing[0]) {
        summary.pagesSkipped++;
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
      summary.pagesInserted++;
    }
  });

  return summary;
}
