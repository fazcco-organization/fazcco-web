/**
 * DEVELOPMENT FIXTURES ONLY.
 * Sample catalogue copied from the original design (design-reference/src/App.tsx) so the
 * storefront can be reviewed before the database exists. It is only served when
 * USE_DEV_FIXTURES=true and is announced on every page by <DevFixtureBanner />.
 * It must never be treated as production data. Delete once the DB layer is live.
 */
import type { Product, ProductImage, PackStyle } from "@/features/products/types";

type Seed = {
  slug: string;
  name: string;
  size: string;
  daily: boolean;
  step: string;
  priceRupees: number;
  pack: PackStyle;
  tint: string;
  copy: string;
  images?: ProductImage[];
};

const seeds: Seed[] = [
  {
    slug: "rice-water-toner",
    name: "Rice Water Toner",
    size: "100 ml",
    daily: true,
    step: "Tone",
    priceRupees: 499,
    pack: "box",
    tint: "#e5d6bb",
    copy: "A refreshing toner with rice water. Make it the step between cleansing and moisturizing.",
    images: [
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197969/fazcco/media/rice-water-toner.jpg", alt: "FAZCCO Rice Water Toner Face Mist", width: 1600, height: 1600 },
    ],
  },
  {
    slug: "retinol-night-cream",
    name: "Retinol Night Cream",
    size: "50 g",
    daily: false,
    step: "Night care",
    priceRupees: 799,
    pack: "creamBox",
    tint: "#e3ccb4",
    copy: "An evening cream with retinol and hyaluronic acid. Follow the directions on the packaging when introducing retinol to your routine.",
    images: [
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197972/fazcco/media/retinol-night-cream.jpg", alt: "FAZCCO Retinol Night Cream jar and box", width: 1000, height: 1000 },
    ],
  },
  { slug: "vitamin-c-sheet-mask", name: "Vitamin C Brightening Face Sheet Mask", size: "25 ml · 1 sheet", daily: false, step: "Mask", priceRupees: 199, pack: "sachet", tint: "#ebd9aa", copy: "A single-use sheet mask with vitamin C, hyaluronic acid, and niacinamide." },
  { slug: "moisturizer", name: "Moisturizer", size: "50 g", daily: true, step: "Moisturize", priceRupees: 549, pack: "jar", tint: "#ddc7b3", copy: "A daily face moisturizer to follow your cleansing and toning steps." },
  {
    slug: "face-wash",
    name: "Face Wash",
    size: "100 ml",
    daily: true,
    step: "Cleanse",
    priceRupees: 449,
    pack: "pump",
    tint: "#ddd5c3",
    copy: "Start your morning or evening ritual with a clean face.",
    images: [
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197967/fazcco/media/face-wash-bottle-box.jpg", alt: "FAZCCO Glutathione + Vitamin C Face Wash bottle and box", width: 1599, height: 1066 },
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197966/fazcco/media/face-wash-box.jpg", alt: "FAZCCO Glutathione + Vitamin C Face Wash box", width: 1066, height: 1599 },
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197970/fazcco/media/face-wash-benefits.jpg", alt: "FAZCCO Glutathione + Vitamin C Face Wash benefits", width: 1080, height: 1350 },
    ],
  },
  {
    slug: "sunscreen-moisturizer",
    name: "Sunscreen Moisturizer",
    size: "100 ml",
    daily: true,
    step: "Day care",
    priceRupees: 649,
    pack: "pump",
    tint: "#e6d4bf",
    copy: "A sunscreen moisturizer for the last step of your morning skincare routine. Follow the directions on the label.",
    images: [
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197968/fazcco/media/sunscreen-spf50.jpg", alt: "FAZCCO Hydra Moisture Sunscreen SPF 50", width: 1600, height: 1600 },
    ],
  },
  {
    slug: "serum",
    name: "Serum",
    size: "30 ml",
    daily: false,
    step: "Treat",
    priceRupees: 699,
    pack: "dropper",
    tint: "#e2cdbf",
    copy: "A facial serum to use after cleansing and before moisturizing, as directed on the label.",
    images: [
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197972/fazcco/media/face-serum.jpg", alt: "FAZCCO Brightening Revitalizing Anti-Aging Face Serum", width: 1000, height: 1000 },
    ],
  },
  {
    slug: "lip-gel",
    name: "Lip Gel",
    size: "15 g",
    daily: false,
    step: "Lip care",
    priceRupees: 299,
    pack: "jar",
    tint: "#e5d5c4",
    copy: "A lip gel for whenever you want to give your lips a little extra care.",
    images: [
      { url: "https://res.cloudinary.com/qkvot2fh/image/upload/v1798197971/fazcco/media/beetroot-lip-balm.jpg", alt: "FAZCCO Beetroot Lip Balm jar and box", width: 1000, height: 1000 },
    ],
  },
];

export const fixtureProducts: Product[] = seeds.map((s) => ({
  id: `fixture-${s.slug}`,
  slug: s.slug,
  name: s.name,
  categorySlug: s.daily ? "daily-essentials" : "treatments",
  categoryName: s.daily ? "Daily essentials" : "Treatments",
  step: s.step,
  description: s.copy,
  packStyle: s.pack,
  tint: s.tint,
  images: s.images ?? [],
  variants: [
    { id: `fixture-${s.slug}-default`, sku: `FIXTURE-${s.slug.toUpperCase()}`, label: s.size, pricePaise: s.priceRupees * 100, inStock: true },
  ],
}));
