/**
 * Cloudinary-hosted editorial and campaign images for the storefront home and about pages.
 * Homepage campaign assets live under `fazcco/homepage/*` with the official FAZCCO logo composited.
 */
export const EDITORIAL_IMAGES = {
  "hero-campaign": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798871793/fazcco/homepage/hero-macro-eye.webp",
  "cream-jar-campaign": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615766/fazcco/homepage/cream-jar-campaign.webp",
  "serum-campaign": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615767/fazcco/homepage/serum-campaign.webp",
  "moisturizer-campaign": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615768/fazcco/homepage/moisturizer-campaign.webp",
  "skincare-collection": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615769/fazcco/homepage/skincare-collection.webp",
  "skincare-routine": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615770/fazcco/homepage/skincare-routine.webp",
  "ingredients-campaign": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615771/fazcco/homepage/ingredients-campaign.webp",
  "recommended-campaign": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615773/fazcco/homepage/recommended-campaign.webp",
  "promotional-banner": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615774/fazcco/homepage/promotional-banner.webp",
  /** Alias preserved for shared pages such as `/about`. */
  open: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798615766/fazcco/homepage/cream-jar-campaign.webp",
} as const;

export type EditorialImageKey = keyof typeof EDITORIAL_IMAGES;
