import { eq } from "drizzle-orm";
import { runWithTransaction, type FazccoDb } from "../../src/lib/db/tx";
import { categories } from "../../src/lib/db/schema";
import { ulid } from "../../src/lib/ulid";
import { INITIAL_CATEGORIES } from "./data/categories.seed";

export type CategorySeedSummary = {
  categoriesInserted: number;
  categoriesSkipped: number;
};

/**
 * Idempotently seeds the approved initial FAZCCO categories.
 * - Matches by unique `slug` and inserts only missing rows inside a transaction.
 * - Never overwrites existing category names, ordering, active status, or Cloudinary `image_asset_id`.
 */
export async function seedCategories(db: FazccoDb): Promise<CategorySeedSummary> {
  const summary: CategorySeedSummary = { categoriesInserted: 0, categoriesSkipped: 0 };

  await runWithTransaction(db, async (tx) => {
    for (const cat of INITIAL_CATEGORIES) {
      const existing = await tx.select({ id: categories.id }).from(categories).where(eq(categories.slug, cat.slug)).limit(1);
      if (existing[0]) {
        summary.categoriesSkipped++;
        continue;
      }
      await tx.insert(categories).values({
        publicId: ulid(),
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        parentId: null,
        imageAssetId: cat.imageAssetId,
        sortOrder: cat.sortOrder,
        isActive: cat.isActive,
      });
      summary.categoriesInserted++;
    }
  });

  return summary;
}
