import { z } from "zod";
import { legalDocs } from "@/content/legal";

export const CMS_PAGES_CACHE_TAG = "cms-pages" as const;
export const cmsPageCacheTag = (slug: string) => `cms-page:${slug}`;

export const CMS_PAGE_KINDS = ["editorial", "legal", "guide"] as const;
export type CmsPageKind = (typeof CMS_PAGE_KINDS)[number];

export type CmsSection = {
  id: string;
  heading: string;
  body: string[];
};

export type CmsPageDto = {
  publicId: string;
  slug: string;
  kind: CmsPageKind;
  eyebrow: string | null;
  title: string;
  intro: string | null;
  sections: CmsSection[];
  seoTitle: string | null;
  seoDescription: string | null;
  isPublished: boolean;
  publishedAt: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByAdminName: string | null;
};

export const RESERVED_CMS_SLUGS = new Set([
  "products",
  "categories",
  "search",
  "cart",
  "checkout",
  "account",
  "login",
  "register",
  "forgot-password",
  "reset-password",
  "track-order",
  "contact",
  "admin",
  "api",
]);

function optionalTrimmed(maxLen: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") return null;
      const trimmed = v.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((v) => v === null || v.length <= maxLen, {
      message: `Must be at most ${maxLen} characters.`,
    })
    .optional()
    .transform((v) => v ?? null);
}

export const cmsSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug must be at least 2 characters.")
  .max(120, "Slug must be at most 120 characters.")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must contain only lowercase letters, numbers, and single hyphens.",
  )
  .refine((slug) => !RESERVED_CMS_SLUGS.has(slug), {
    message: "This slug is reserved by a core application route.",
  });

export const cmsSectionSchema = z.object({
  id: z.string().trim().min(1).max(64),
  heading: z.string().trim().min(1, "Section heading is required.").max(180),
  body: z
    .array(z.string().trim().min(1, "Paragraph cannot be empty.").max(4000))
    .min(1, "Each section must contain at least one paragraph.")
    .max(20),
});

export const cmsPageInputSchema = z.object({
  slug: cmsSlugSchema,
  kind: z.enum(CMS_PAGE_KINDS),
  eyebrow: optionalTrimmed(120),
  title: z.string().trim().min(1, "Page title is required.").max(180),
  intro: optionalTrimmed(1000),
  sections: z
    .array(cmsSectionSchema)
    .min(1, "At least one content section is required.")
    .max(30),
  seoTitle: optionalTrimmed(160),
  seoDescription: optionalTrimmed(320),
  isPublished: z.boolean().optional(),
});

export type CmsPageInput = z.infer<typeof cmsPageInputSchema>;

export const publishCmsPageSchema = z.object({
  isPublished: z.boolean(),
});

export function parseCmsSectionsJson(rawJson: string | null | undefined): CmsSection[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    const validated = z.array(cmsSectionSchema).safeParse(parsed);
    return validated.success ? validated.data : [];
  } catch {
    return [];
  }
}

export type InitialCmsPageSeed = {
  slug: string;
  kind: CmsPageKind;
  eyebrow: string;
  title: string;
  intro: string | null;
  sections: CmsSection[];
  seoTitle: string;
  seoDescription: string;
  isPublished: boolean;
  isSystem: boolean;
};

export const DEFAULT_ABOUT_PAGE: InitialCmsPageSeed = {
  slug: "about",
  kind: "editorial",
  eyebrow: "About FAZCCO",
  title: "Formulated with intention",
  intro: null,
  sections: [
    {
      id: "about-philosophy",
      heading: "Conscious simplicity",
      body: [
        "FAZCCO is about conscious simplicity: a collection of essentials for the steps you come back to every day.",
        "Build a routine that fits your skin and the time you have, from a fresh cleanse to a final touch of moisture.",
      ],
    },
  ],
  seoTitle: "About FAZCCO",
  seoDescription: "FAZCCO is about conscious simplicity: essentials for the steps you come back to every day.",
  isPublished: true,
  isSystem: true,
};

const LEGAL_CONFIRMATION_NOTE: Record<string, string> = {
  "shipping-policy":
    "Draft template awaiting client confirmation: confirm dispatch timelines, courier partners, delivery estimates, and PIN code restrictions before publishing.",
  "returns-refunds":
    "Draft template awaiting client confirmation: confirm return/replacement window, damaged-item claim timeframe, and refund processing SLA before publishing.",
  "privacy-policy":
    "Draft template awaiting client confirmation: confirm data retention periods, cookie usage, and grievance/privacy contact details before publishing.",
  terms:
    "Draft template awaiting client confirmation: confirm governing law/jurisdiction (Kerala, India), pricing/order terms, and legal entity details before publishing.",
};

export const INITIAL_CMS_PAGES: InitialCmsPageSeed[] = [
  DEFAULT_ABOUT_PAGE,
  ...legalDocs.map((doc): InitialCmsPageSeed => ({
    slug: doc.slug,
    kind: "legal",
    eyebrow: "Policies",
    title: doc.title,
    intro: LEGAL_CONFIRMATION_NOTE[doc.slug] ?? null,
    sections: doc.sections.map((s, idx) => ({
      id: `${doc.slug}-sec-${idx + 1}`,
      heading: s.heading,
      body: [...s.body],
    })),
    seoTitle: doc.title,
    seoDescription: doc.description,
    // Legal pages are intentionally seeded as drafts until explicitly reviewed and published by an admin.
    isPublished: false,
    isSystem: true,
  })),
];
