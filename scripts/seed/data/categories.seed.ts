export type SeedCategory = {
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  imageAssetId: null;
};

/**
 * Approved initial categories extracted from the original FAZCCO Figma design.
 * `imageAssetId` stays NULL until real Cloudinary assets are uploaded in Phase 4.
 */
export const INITIAL_CATEGORIES: readonly SeedCategory[] = [
  {
    slug: "daily-essentials",
    name: "Daily essentials",
    description: null,
    sortOrder: 1,
    isActive: true,
    imageAssetId: null,
  },
  {
    slug: "treatments",
    name: "Treatments",
    description: null,
    sortOrder: 2,
    isActive: true,
    imageAssetId: null,
  },
] as const;
