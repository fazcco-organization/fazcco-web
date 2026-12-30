import { z } from "zod";
import { footerLinks, navLinks } from "@/config/site";
import { EDITORIAL_IMAGES } from "@/lib/editorial-images";

export const HOME_SECTIONS_SETTINGS_KEY = "home_sections" as const;
export const SITE_NAVIGATION_SETTINGS_KEY = "site_navigation" as const;
export const SITE_FOOTER_SETTINGS_KEY = "site_footer" as const;

export const HOME_CMS_CACHE_TAG = "cms-home-sections" as const;
export const NAVIGATION_CMS_CACHE_TAG = "cms-site-navigation" as const;
export const FOOTER_CMS_CACHE_TAG = "cms-site-footer" as const;

/**
 * Validates internal paths (`/products`, `/#story`, `/search?q=...`) and safe http(s) URLs.
 * Blocks unsafe protocols such as `javascript:`, `data:`, and `vbscript:`.
 */
export function isSafeHref(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (value.startsWith("//")) return false;
  if (value.startsWith("/")) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const safeHrefSchema = z
  .string()
  .trim()
  .min(1, "Destination URL is required.")
  .max(400, "Destination URL is too long.")
  .refine(isSafeHref, {
    message: "Destination must be a relative path (/...) or an http(s):// URL.",
  });

export const safeImageUrlSchema = z
  .string()
  .trim()
  .min(1, "Image URL is required.")
  .max(512, "Image URL is too long.")
  .refine(isSafeHref, {
    message: "Image URL must be a relative path or an http(s):// URL.",
  });

const baseSection = {
  enabled: z.boolean(),
  sortOrder: z.number().int().min(1).max(20),
  label: z.string().trim().min(1).max(80),
};

export const heroSectionSchema = z.object({
  ...baseSection,
  id: z.literal("hero"),
  type: z.literal("hero"),
  title: z.string().trim().min(1, "Hero title is required.").max(60),
  imageUrl: safeImageUrlSchema,
  imageAlt: z.string().trim().max(255).default(""),
});

export const storySectionSchema = z.object({
  ...baseSection,
  id: z.literal("story"),
  type: z.literal("story"),
  heading: z.string().trim().min(1, "Heading is required.").max(160),
  paragraphs: z.array(z.string().trim().min(1).max(600)).min(1).max(5),
  ctaLabel: z.string().trim().min(1).max(60),
  ctaHref: safeHrefSchema,
  imageUrl: safeImageUrlSchema,
  imageAlt: z.string().trim().max(255).default(""),
});

export const careSectionSchema = z.object({
  ...baseSection,
  id: z.literal("care"),
  type: z.literal("care"),
  heading: z.string().trim().min(1, "Heading is required.").max(160),
  description: z.string().trim().min(1).max(600),
  leftTiles: z
    .array(
      z.object({
        imageUrl: safeImageUrlSchema,
        imageAlt: z.string().trim().max(255).default(""),
        href: safeHrefSchema,
      }),
    )
    .length(2),
  bottomImageUrl: safeImageUrlSchema,
  bottomImageAlt: z.string().trim().max(255).default(""),
});

export const rangeSectionSchema = z.object({
  ...baseSection,
  id: z.literal("range"),
  type: z.literal("range"),
  watermarkText: z.string().trim().min(1).max(20),
  heading: z.string().trim().min(1, "Heading is required.").max(160),
  subtitle: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(600),
  ctaLabel: z.string().trim().min(1).max(60),
  ctaHref: safeHrefSchema,
  primaryImageUrl: safeImageUrlSchema,
  primaryImageAlt: z.string().trim().max(255).default(""),
  secondaryImageUrl: safeImageUrlSchema,
  secondaryImageAlt: z.string().trim().max(255).default(""),
});

export const ingredientsSectionSchema = z.object({
  ...baseSection,
  id: z.literal("ingredients"),
  type: z.literal("ingredients"),
  heading: z.string().trim().min(1, "Heading is required.").max(160),
  description: z.string().trim().min(1).max(600),
  ctaLabel: z.string().trim().min(1).max(60),
  ctaHref: safeHrefSchema,
  badges: z.array(z.string().trim().min(1).max(40)).min(1).max(5),
  foregroundImageUrl: safeImageUrlSchema,
  foregroundImageAlt: z.string().trim().max(255).default(""),
  backgroundImageUrl: safeImageUrlSchema,
});

export const routineSectionSchema = z.object({
  ...baseSection,
  id: z.literal("routine"),
  type: z.literal("routine"),
  editorialLine1: z.string().trim().min(1).max(40),
  editorialLine2: z.string().trim().min(1).max(40),
  heading: z.string().trim().min(1, "Heading is required.").max(160),
  description: z.string().trim().min(1).max(600),
  ctaLabel: z.string().trim().min(1).max(60),
  ctaHref: safeHrefSchema,
  tiles: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        href: safeHrefSchema,
        imageUrl: safeImageUrlSchema,
      }),
    )
    .min(1)
    .max(6),
  editorialImages: z.array(safeImageUrlSchema).length(3),
});

export const recommendedSectionSchema = z.object({
  ...baseSection,
  id: z.literal("recommended"),
  type: z.literal("recommended"),
  title: z.string().trim().min(1, "Title is required.").max(120),
  intro: z.string().trim().min(1).max(300),
  maxItems: z.number().int().min(1).max(16),
  backgroundImageUrl: safeImageUrlSchema,
});

export const philosophySectionSchema = z.object({
  ...baseSection,
  id: z.literal("philosophy"),
  type: z.literal("philosophy"),
  heading: z.string().trim().min(1, "Heading is required.").max(200),
  subtitle: z.string().trim().min(1).max(200),
  backgroundImageUrl: safeImageUrlSchema,
});

export const homeSectionSchema = z.discriminatedUnion("type", [
  heroSectionSchema,
  storySectionSchema,
  careSectionSchema,
  rangeSectionSchema,
  ingredientsSectionSchema,
  routineSectionSchema,
  recommendedSectionSchema,
  philosophySectionSchema,
]);

export type HomeSection = z.infer<typeof homeSectionSchema>;

export const homeSectionsConfigSchema = z
  .object({
    sections: z.array(homeSectionSchema).length(8),
  })
  .superRefine((val, ctx) => {
    const ids = new Set(val.sections.map((s) => s.id));
    if (ids.size !== 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Homepage sections must contain unique section IDs.",
      });
    }
  });

export type HomeSectionsConfig = z.infer<typeof homeSectionsConfigSchema>;

export const DEFAULT_HOME_SECTIONS_CONFIG: HomeSectionsConfig = {
  sections: [
    {
      id: "hero",
      type: "hero",
      label: "Hero Banner",
      enabled: true,
      sortOrder: 1,
      title: "FAZCCO",
      imageUrl: EDITORIAL_IMAGES["hero-campaign"],
      imageAlt: "",
    },
    {
      id: "story",
      type: "story",
      label: "Brand Story",
      enabled: true,
      sortOrder: 2,
      heading: "A new philosophy of everyday skin care",
      paragraphs: [
        "FAZCCO is about conscious simplicity: a collection of essentials for the steps you come back to every day.",
        "Build a routine that fits your skin and the time you have.",
      ],
      ctaLabel: "Discover the ritual",
      ctaHref: "/#routine",
      imageUrl: EDITORIAL_IMAGES["cream-jar-campaign"],
      imageAlt: "Open FAZCCO moisturizer jar with its gold lid suspended above it",
    },
    {
      id: "care",
      type: "care",
      label: "Pure Care Strip",
      enabled: true,
      sortOrder: 3,
      heading: "Pure care by nature",
      description:
        "From a fresh cleanse to a final touch of moisture, these are the small steps that make up a daily skincare ritual.",
      leftTiles: [
        {
          imageUrl: EDITORIAL_IMAGES["serum-campaign"],
          imageAlt: "Explore FAZCCO Serum",
          href: "/search?q=serum",
        },
        {
          imageUrl: EDITORIAL_IMAGES["moisturizer-campaign"],
          imageAlt: "Explore FAZCCO Face Wash",
          href: "/search?q=face%20wash",
        },
      ],
      bottomImageUrl: EDITORIAL_IMAGES["skincare-collection"],
      bottomImageAlt: "FAZCCO skincare jars and bottles arranged on stone",
    },
    {
      id: "range",
      type: "range",
      label: "All-in-One Routine",
      enabled: true,
      sortOrder: 4,
      watermarkText: "new",
      heading: "All-in-one skincare routine",
      subtitle: "The essentials for day and night, brought together in one collection.",
      description:
        "Choose the steps your routine needs, from Face Wash and Rice Water Toner to moisturizer, masks, and evening care.",
      ctaLabel: "View catalog",
      ctaHref: "/products",
      primaryImageUrl: EDITORIAL_IMAGES["skincare-routine"],
      primaryImageAlt: "Three FAZCCO skincare bottles in ivory, beige, and muted olive",
      secondaryImageUrl: EDITORIAL_IMAGES["skincare-collection"],
      secondaryImageAlt: "A line of FAZCCO skincare essentials",
    },
    {
      id: "ingredients",
      type: "ingredients",
      label: "Ingredients Spotlight",
      enabled: true,
      sortOrder: 5,
      heading: "The anatomy of everyday care",
      description:
        "Look for retinol and hyaluronic acid in our Night Cream, and vitamin C, hyaluronic acid, and niacinamide in our Brightening Face Sheet Mask.",
      ctaLabel: "Explore the sheet mask",
      ctaHref: "/search?q=sheet%20mask",
      badges: ["Hyaluronic acid", "Vitamin C", "Niacinamide"],
      foregroundImageUrl: EDITORIAL_IMAGES["ingredients-campaign"],
      foregroundImageAlt: "FAZCCO moisturizer with a dab of cream beside it",
      backgroundImageUrl: EDITORIAL_IMAGES["recommended-campaign"],
    },
    {
      id: "routine",
      type: "routine",
      label: "Step-by-Step Ritual",
      enabled: true,
      sortOrder: 6,
      editorialLine1: "Gentle care.",
      editorialLine2: "Real balance.",
      heading: "A step-by-step skincare ritual",
      description:
        "Start with the basics or add a targeted step. Explore the full range to find what fits your routine.",
      ctaLabel: "View full catalog",
      ctaHref: "/products",
      tiles: [
        { name: "Cleanse", href: "/search?q=Cleanse", imageUrl: EDITORIAL_IMAGES["skincare-routine"] },
        { name: "Tone", href: "/search?q=Tone", imageUrl: EDITORIAL_IMAGES["cream-jar-campaign"] },
        { name: "Moisturize", href: "/search?q=Moisturize", imageUrl: EDITORIAL_IMAGES["ingredients-campaign"] },
        { name: "Night care", href: "/search?q=Night%20care", imageUrl: EDITORIAL_IMAGES["skincare-collection"] },
      ],
      editorialImages: [
        EDITORIAL_IMAGES["promotional-banner"],
        EDITORIAL_IMAGES["ingredients-campaign"],
        EDITORIAL_IMAGES["hero-campaign"],
      ],
    },
    {
      id: "recommended",
      type: "recommended",
      label: "Recommended Products",
      enabled: true,
      sortOrder: 7,
      title: "Recommended products",
      intro: "A few essentials to get you started.",
      maxItems: 8,
      backgroundImageUrl: EDITORIAL_IMAGES["recommended-campaign"],
    },
    {
      id: "philosophy",
      type: "philosophy",
      label: "Philosophy Banner",
      enabled: true,
      sortOrder: 8,
      heading: "Formulated with intention. Designed for real skin.",
      subtitle: "Everyday care, one step at a time.",
      backgroundImageUrl: EDITORIAL_IMAGES["promotional-banner"],
    },
  ],
};

// ---------------- Navigation CMS ----------------

export const ESSENTIAL_NAV_HREFS = new Set(["/products"]);

export const navLinkItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1, "Label is required.").max(60),
  href: safeHrefSchema,
  enabled: z.boolean(),
  sortOrder: z.number().int().min(1).max(50),
  isExternal: z.boolean().default(false),
  isEssential: z.boolean().default(false),
});

export type NavLinkItem = z.infer<typeof navLinkItemSchema>;

export const siteNavigationConfigSchema = z
  .object({
    headerLinks: z.array(navLinkItemSchema).min(1).max(12),
  })
  .superRefine((val, ctx) => {
    const hrefs = new Set<string>();
    const labels = new Set<string>();
    for (const item of val.headerLinks) {
      const h = item.href.toLowerCase();
      const l = item.label.toLowerCase();
      if (hrefs.has(h)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate navigation destination "${item.href}".`,
        });
      }
      if (labels.has(l)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate navigation label "${item.label}".`,
        });
      }
      hrefs.add(h);
      labels.add(l);
    }

    const hasCatalog = val.headerLinks.some(
      (item) => item.href === "/products" && item.enabled,
    );
    if (!hasCatalog) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The essential Catalog (/products) navigation link must remain present and enabled.",
      });
    }
  });

export type SiteNavigationConfig = z.infer<typeof siteNavigationConfigSchema>;

export const DEFAULT_SITE_NAVIGATION_CONFIG: SiteNavigationConfig = {
  headerLinks: navLinks.map((l, idx) => ({
    id: `nav-${idx + 1}`,
    label: l.label,
    href: l.href,
    enabled: true,
    sortOrder: idx + 1,
    isExternal: false,
    isEssential: ESSENTIAL_NAV_HREFS.has(l.href),
  })),
};

// ---------------- Footer CMS ----------------

export const footerLinkItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1, "Link label is required.").max(60),
  href: safeHrefSchema,
  enabled: z.boolean(),
  isExternal: z.boolean().default(false),
});

export const footerLinkGroupSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1, "Group title is required.").max(60),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(1).max(10),
  links: z.array(footerLinkItemSchema).min(1).max(12),
});

export const siteFooterConfigSchema = z.object({
  description: z.string().trim().min(1, "Footer description is required.").max(220),
  copyrightNote: z.string().trim().min(1, "Copyright note is required.").max(120),
  showContactSection: z.boolean(),
  showSocialLinks: z.boolean(),
  linkGroups: z.array(footerLinkGroupSchema).min(1).max(4),
});

export type FooterLinkGroup = z.infer<typeof footerLinkGroupSchema>;
export type SiteFooterConfig = z.infer<typeof siteFooterConfigSchema>;

export const DEFAULT_SITE_FOOTER_CONFIG: SiteFooterConfig = {
  description: "Everyday skincare by FAZCCO.",
  copyrightNote: "All rights reserved.",
  showContactSection: true,
  showSocialLinks: true,
  linkGroups: [
    {
      id: "shop",
      title: "Shop",
      enabled: true,
      sortOrder: 1,
      links: footerLinks.shop.map((l, idx) => ({
        id: `shop-${idx + 1}`,
        label: l.label,
        href: l.href,
        enabled: true,
        isExternal: false,
      })),
    },
    {
      id: "company",
      title: "Company",
      enabled: true,
      sortOrder: 2,
      links: footerLinks.company.map((l, idx) => ({
        id: `company-${idx + 1}`,
        label: l.label,
        href: l.href,
        enabled: true,
        isExternal: false,
      })),
    },
    {
      id: "policies",
      title: "Policies",
      enabled: true,
      sortOrder: 3,
      links: footerLinks.policies.map((l, idx) => ({
        id: `policies-${idx + 1}`,
        label: l.label,
        href: l.href,
        enabled: true,
        isExternal: false,
      })),
    },
  ],
};

export function parseHomeSectionsJson(rawJson: string | null | undefined): HomeSectionsConfig {
  if (!rawJson) return DEFAULT_HOME_SECTIONS_CONFIG;
  try {
    const parsed = homeSectionsConfigSchema.safeParse(JSON.parse(rawJson));
    if (!parsed.success) return DEFAULT_HOME_SECTIONS_CONFIG;
    return {
      sections: [...parsed.data.sections].sort((a, b) => a.sortOrder - b.sortOrder),
    };
  } catch {
    return DEFAULT_HOME_SECTIONS_CONFIG;
  }
}

export function parseSiteNavigationJson(rawJson: string | null | undefined): SiteNavigationConfig {
  if (!rawJson) return DEFAULT_SITE_NAVIGATION_CONFIG;
  try {
    const parsed = siteNavigationConfigSchema.safeParse(JSON.parse(rawJson));
    if (!parsed.success) return DEFAULT_SITE_NAVIGATION_CONFIG;
    return {
      headerLinks: [...parsed.data.headerLinks].sort((a, b) => a.sortOrder - b.sortOrder),
    };
  } catch {
    return DEFAULT_SITE_NAVIGATION_CONFIG;
  }
}

export function parseSiteFooterJson(rawJson: string | null | undefined): SiteFooterConfig {
  if (!rawJson) return DEFAULT_SITE_FOOTER_CONFIG;
  try {
    const parsed = siteFooterConfigSchema.safeParse(JSON.parse(rawJson));
    if (!parsed.success) return DEFAULT_SITE_FOOTER_CONFIG;
    return {
      ...parsed.data,
      linkGroups: [...parsed.data.linkGroups].sort((a, b) => a.sortOrder - b.sortOrder),
    };
  } catch {
    return DEFAULT_SITE_FOOTER_CONFIG;
  }
}
