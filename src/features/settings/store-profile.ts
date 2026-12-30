import { z } from "zod";

export const STORE_PROFILE_SETTINGS_KEY = "store_profile" as const;
export const STORE_PROFILE_CACHE_TAG = "store-profile" as const;

export type StoreSocialLinks = {
  instagram: string | null;
  facebook: string | null;
  youtube: string | null;
};

export type StoreProfile = {
  businessName: string;
  tagline: string;
  websiteUrl: string;
  supportEmail: string;
  supportPhone: string;
  businessAddress: string;
  googleMapsUrl: string;
  whatsapp: string | null;
  supportHours: string | null;
  socialLinks: StoreSocialLinks;
  gstin: string | null;
  currency: "INR";
};

export const DEFAULT_STORE_PROFILE: StoreProfile = {
  businessName: "FAZCCO",
  tagline: "The Art of Everyday Skincare",
  websiteUrl: "https://www.fazcco.com",
  supportEmail: "info@fazcco.com",
  supportPhone: "+91 9645117229",
  businessAddress: "Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India",
  googleMapsUrl: "https://maps.app.goo.gl/y3npFe5oULpC1cbE8",
  whatsapp: null,
  supportHours: null,
  socialLinks: {
    instagram: null,
    facebook: null,
    youtube: null,
  },
  gstin: null,
  currency: "INR",
};

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function optionalTrimmedString(maxLen: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") return null;
      const trimmed = v.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((v) => v === null || v.length <= maxLen, {
      message: `Must be at most ${maxLen} characters.`,
    });
}

function optionalHttpUrlSchema(label: string, maxLen = 300) {
  return optionalTrimmedString(maxLen).refine(
    (v) => v === null || isValidHttpUrl(v),
    { message: `${label} must be a valid http:// or https:// URL.` },
  );
}

const requiredHttpUrlSchema = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(300, `${label} must be at most 300 characters.`)
    .refine(isValidHttpUrl, {
      message: `${label} must be a valid http:// or https:// URL.`,
    });

const phoneSchema = z
  .string()
  .trim()
  .min(7, "Customer care phone must be at least 7 characters.")
  .max(32, "Customer care phone must be at most 32 characters.")
  .refine((v) => /^[+\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 7, {
    message: "Enter a valid phone number.",
  });

const optionalPhoneSchema = optionalTrimmedString(32).refine(
  (v) => v === null || (/^[+\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 10),
  { message: "WhatsApp number must contain at least 10 digits." },
);

const gstinSchema = optionalTrimmedString(20)
  .transform((v) => (v ? v.toUpperCase() : null))
  .refine(
    (v) => v === null || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(v),
    { message: "Enter a valid 15-character GSTIN or leave blank." },
  );

export const storeProfileInputSchema = z.object({
  businessName: z.string().trim().min(1, "Business name is required.").max(120),
  tagline: z.string().trim().min(1, "Tagline is required.").max(180),
  websiteUrl: requiredHttpUrlSchema("Website URL"),
  supportEmail: z.string().trim().email("Enter a valid support email address.").max(255),
  supportPhone: phoneSchema,
  businessAddress: z.string().trim().min(5, "Business address is required.").max(500),
  googleMapsUrl: requiredHttpUrlSchema("Google Maps URL"),
  whatsapp: optionalPhoneSchema,
  supportHours: optionalTrimmedString(160),
  socialLinks: z
    .object({
      instagram: optionalHttpUrlSchema("Instagram URL"),
      facebook: optionalHttpUrlSchema("Facebook URL"),
      youtube: optionalHttpUrlSchema("YouTube URL"),
    })
    .default({ instagram: null, facebook: null, youtube: null }),
  gstin: gstinSchema,
});

export type StoreProfileInput = z.infer<typeof storeProfileInputSchema>;

function pickNonEmptyString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

function pickOptionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Parses a raw `site_settings.value_json` payload into a validated `StoreProfile`,
 * gracefully migrating legacy `store_profile` records (`name`, `null` contact fields)
 * by falling back to confirmed FAZCCO defaults for required fields.
 */
export function parseStoreProfileJson(rawJson: string | null | undefined): StoreProfile {
  if (!rawJson) return DEFAULT_STORE_PROFILE;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return DEFAULT_STORE_PROFILE;
  }

  if (!parsed || typeof parsed !== "object") {
    return DEFAULT_STORE_PROFILE;
  }

  const record = parsed as Record<string, unknown>;
  const rawSocial =
    record.socialLinks && typeof record.socialLinks === "object"
      ? (record.socialLinks as Record<string, unknown>)
      : {};

  const candidate: StoreProfileInput = {
    businessName: pickNonEmptyString(
      record.businessName ?? record.name,
      DEFAULT_STORE_PROFILE.businessName,
    ),
    tagline: pickNonEmptyString(record.tagline, DEFAULT_STORE_PROFILE.tagline),
    websiteUrl: pickNonEmptyString(record.websiteUrl, DEFAULT_STORE_PROFILE.websiteUrl),
    supportEmail: pickNonEmptyString(record.supportEmail, DEFAULT_STORE_PROFILE.supportEmail),
    supportPhone: pickNonEmptyString(record.supportPhone, DEFAULT_STORE_PROFILE.supportPhone),
    businessAddress: pickNonEmptyString(
      record.businessAddress,
      DEFAULT_STORE_PROFILE.businessAddress,
    ),
    googleMapsUrl: pickNonEmptyString(record.googleMapsUrl, DEFAULT_STORE_PROFILE.googleMapsUrl),
    whatsapp: pickOptionalString(record.whatsapp),
    supportHours: pickOptionalString(record.supportHours),
    socialLinks: {
      instagram: pickOptionalString(rawSocial.instagram),
      facebook: pickOptionalString(rawSocial.facebook),
      youtube: pickOptionalString(rawSocial.youtube),
    },
    gstin: pickOptionalString(record.gstin),
  };

  const validated = storeProfileInputSchema.safeParse(candidate);
  if (!validated.success) {
    return DEFAULT_STORE_PROFILE;
  }

  return {
    ...validated.data,
    currency: "INR",
  };
}

export function formatPhoneHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, "");
  return `tel:${cleaned}`;
}

export function formatWhatsappHref(whatsapp: string): string | null {
  const digits = whatsapp.replace(/\D/g, "");
  return digits.length >= 10 ? `https://wa.me/${digits}` : null;
}

/**
 * Builds an API-key-free Google Maps embed URL from the store's configured business address.
 * Never uses short `maps.app.goo.gl` links as an iframe source.
 */
export function buildGoogleMapsEmbedUrl(businessAddress: string): string {
  const query = encodeURIComponent(businessAddress.trim() || DEFAULT_STORE_PROFILE.businessAddress);
  return `https://maps.google.com/maps?q=${query}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
}
