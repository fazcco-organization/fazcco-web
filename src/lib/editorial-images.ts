/**
 * Cloudinary-hosted editorial images for the storefront home and about pages.
 * Uploaded from `public/images/*` via `scripts/upload-cloudinary-media.ts`.
 */
export const EDITORIAL_IMAGES = {
  cream: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197956/fazcco/editorial/cream.webp",
  eye: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197958/fazcco/editorial/eye.webp",
  hero: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197959/fazcco/editorial/hero.webp",
  open: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197960/fazcco/editorial/open.webp",
  "range-editorial": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197961/fazcco/editorial/range-editorial.webp",
  ritual: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197962/fazcco/editorial/ritual.webp",
  "routine-editorial": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197963/fazcco/editorial/routine-editorial.webp",
  "serum-editorial": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197964/fazcco/editorial/serum-editorial.webp",
  "wash-editorial": "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197965/fazcco/editorial/wash-editorial.webp",
} as const;

export type EditorialImageKey = keyof typeof EDITORIAL_IMAGES;
