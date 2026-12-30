import { z } from "zod";
import { isDistrictInState } from "@/config/india-districts";
import { INDIA_STATES } from "@/config/india-states";
import {
  productAdditionalInfoSchema,
  productFaqsSchema,
  productHowToUseSchema,
  productIngredientsSchema,
} from "@/features/products/supplementary";
import { ORDER_STATUS_VALUES, PAYMENT_STATUS_VALUES } from "@/lib/db/schema/commerce";
import { MAX_LINE_QUANTITY } from "@/config/site";

const VALID_STATE_CODES = new Set<string>(INDIA_STATES.map(([code]) => code));

export const emailSchema = z.string().trim().email("Please enter a valid email address.").max(255).transform((v) => v.toLowerCase());

export const passwordSchema = z.string().min(8, "Password must be at least 8 characters.").max(128, "Password is too long.");

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+\s-]{10,15}$/, "Please enter a valid 10-digit mobile number.");

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().optional(),
    phone: phoneSchema.optional().or(z.literal("")).transform((v) => v || undefined),
  })
  .refine((data) => data.confirmPassword === undefined || data.confirmPassword === data.password, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  phone: phoneSchema.optional().or(z.literal("")).transform((v) => v || undefined),
});

export const customerAddressSchema = z
  .object({
    label: z.string().trim().max(64).optional().or(z.literal("")).transform((v) => v || undefined),
    fullName: z.string().trim().min(2, "Full name is required.").max(120),
    phone: phoneSchema,
    line1: z.string().trim().min(3, "Address line 1 is required.").max(255),
    line2: z.string().trim().max(255).optional().or(z.literal("")).transform((v) => v || undefined),
    city: z.string().trim().min(2, "City is required.").max(100),
    district: z.string().trim().min(2, "District is required.").max(100),
    stateCode: z
      .string()
      .trim()
      .toUpperCase()
      .refine((code) => VALID_STATE_CODES.has(code), "Please select a valid Indian state."),
    pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Please enter a valid 6-digit PIN code."),
    isDefault: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (VALID_STATE_CODES.has(data.stateCode) && !isDistrictInState(data.stateCode, data.district)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["district"],
        message: "Please select a valid district for the selected state.",
      });
    }
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required.").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const contactFormSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120, "Full name is too long."),
  email: emailSchema,
  phone: phoneSchema.optional().or(z.literal("")).transform((v) => v || undefined),
  subject: z.string().trim().min(3, "Subject must be at least 3 characters.").max(160, "Subject is too long."),
  message: z.string().trim().min(10, "Message must be at least 10 characters.").max(2000, "Message must be 2000 characters or fewer."),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, "Reset token is invalid.").max(128),
  password: passwordSchema,
});

export const addCartItemSchema = z.object({
  variantId: z.string().trim().min(1, "Variant is required.").max(64),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY).default(1),
});

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY),
});

export const applyCouponSchema = z.object({
  code: z
    .string()
    .trim()
    .max(64)
    .transform((v) => v.toUpperCase())
    .nullable(),
});

export const shippingAddressSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name is required.").max(120),
    phone: phoneSchema,
    email: emailSchema,
    line1: z.string().trim().min(3, "Address line 1 is required.").max(255),
    line2: z.string().trim().max(255).optional().or(z.literal("")).transform((v) => v || undefined),
    city: z.string().trim().min(2, "City is required.").max(100),
    district: z.string().trim().min(2, "District is required.").max(100),
    stateCode: z
      .string()
      .trim()
      .toUpperCase()
      .refine((code) => VALID_STATE_CODES.has(code), "Please select a valid Indian state."),
    pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Please enter a valid 6-digit PIN code."),
  })
  .superRefine((data, ctx) => {
    if (VALID_STATE_CODES.has(data.stateCode) && !isDistrictInState(data.stateCode, data.district)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["district"],
        message: "Please select a valid district for the selected state.",
      });
    }
  });

export const checkoutQuoteSchema = z.object({
  stateCode: z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => VALID_STATE_CODES.has(code), "Please select a valid Indian state."),
  couponCode: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v.toUpperCase() : undefined)),
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1).max(64),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
      }),
    )
    .max(50)
    .optional(),
});

export const createOrderSchema = z
  .object({
    checkoutMode: z.enum(["bag", "buy_now"]).default("bag"),
    paymentMethod: z.enum(["razorpay", "cod"]).default("razorpay"),
    shippingAddress: shippingAddressSchema,
    couponCode: z
      .string()
      .trim()
      .max(64)
      .optional()
      .transform((v) => (v ? v.toUpperCase() : undefined)),
    customerNotes: z.string().trim().max(500).optional().or(z.literal("")).transform((v) => v || undefined),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    items: z
      .array(
        z.object({
          variantId: z.string().trim().min(1).max(64),
          quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        }),
      )
      .max(50)
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.checkoutMode === "buy_now" && (!data.items || data.items.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Buy Now checkout requires at least one item.",
      });
    }
  });

export const trackOrderSchema = z
  .object({
    orderNumber: z.string().trim().min(4).max(32).transform((v) => v.toUpperCase()).optional(),
    email: emailSchema.optional(),
    trackingToken: z.string().trim().min(16).max(128).optional(),
  })
  .refine((v) => Boolean(v.trackingToken || (v.orderNumber && v.email)), {
    message: "Provide either a tracking token or both order number and email.",
  });

export const productListQuerySchema = z.object({
  category: z.string().trim().max(120).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});

export function slugifyCategory(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export const categorySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Slug is required.")
  .max(120, "Slug must be 120 characters or fewer.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may only contain lowercase letters, numbers, and hyphens.");

export const categoryListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(2, "Category name must be at least 2 characters.").max(120, "Category name is too long."),
  slug: categorySlugSchema.optional().or(z.literal("")).transform((v) => v || undefined),
  description: z.string().trim().max(2000).nullable().optional().transform((v) => (v === "" ? null : v)),
  imageAssetId: z.string().trim().min(1).max(64).nullable().optional().transform((v) => (v === "" ? null : v)),
  sortOrder: z.coerce.number().int().min(0, "Sort order must be 0 or greater.").max(99999).default(0),
  isActive: z.boolean().default(true),
  seoTitle: z.string().trim().max(160).nullable().optional().transform((v) => (v === "" ? null : v)),
  seoDescription: z.string().trim().max(320).nullable().optional().transform((v) => (v === "" ? null : v)),
});

export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(2, "Category name must be at least 2 characters.").max(120).optional(),
    slug: categorySlugSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional().transform((v) => (v === "" ? null : v)),
    imageAssetId: z.string().trim().min(1).max(64).nullable().optional().transform((v) => (v === "" ? null : v)),
    sortOrder: z.coerce.number().int().min(0, "Sort order must be 0 or greater.").max(99999).optional(),
    isActive: z.boolean().optional(),
    seoTitle: z.string().trim().max(160).nullable().optional().transform((v) => (v === "" ? null : v)),
    seoDescription: z.string().trim().max(320).nullable().optional().transform((v) => (v === "" ? null : v)),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Provide at least one field to update.",
  });

export const reorderCategoriesSchema = z.object({
  items: z
    .array(
      z.object({
        publicId: z.string().trim().min(1).max(64),
        sortOrder: z.number().int().min(0).max(99999),
      }),
    )
    .min(1, "At least one category is required.")
    .max(200),
});

export const PRODUCT_STATUS_VALUES = ["draft", "active", "archived"] as const;
export const PACK_STYLE_VALUES = ["box", "creamBox", "sachet", "jar", "pump", "dropper"] as const;

export const productSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Slug is required.")
  .max(160, "Slug must be 160 characters or fewer.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may only contain lowercase letters, numbers, and hyphens.");

export const adminProductListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["all", "draft", "active", "archived"]).default("all"),
  category: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminVariantInputSchema = z
  .object({
    publicId: z.string().trim().min(1).max(64).optional(),
    label: z.string().trim().min(1, "Variant label is required.").max(80, "Variant label is too long."),
    sku: z
      .string()
      .trim()
      .min(2, "SKU must be at least 2 characters.")
      .max(80, "SKU must be 80 characters or fewer.")
      .regex(/^[A-Za-z0-9_-]+$/, "SKU may only contain letters, numbers, hyphens, and underscores."),
    pricePaise: z.number().int("Price must be a whole number of paise.").min(100, "Price must be at least ₹1.").max(100_000_000),
    salePricePaise: z
      .number()
      .int("Sale price must be a whole number of paise.")
      .min(100, "Sale price must be at least ₹1.")
      .max(100_000_000)
      .nullable()
      .optional(),
    sortOrder: z.coerce.number().int().min(0).max(99999).default(0),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.salePricePaise == null || v.salePricePaise < v.pricePaise, {
    message: "Sale price must be less than the regular price.",
    path: ["salePricePaise"],
  });

export const adminProductImageInputSchema = z.object({
  assetId: z.string().trim().min(1).max(64),
  altText: z.string().trim().max(255).nullable().optional().transform((v) => (v === "" ? null : v)),
  sortOrder: z.coerce.number().int().min(0).max(99999).default(0),
});

export const createProductSchema = z
  .object({
    name: z.string().trim().min(2, "Product name must be at least 2 characters.").max(180, "Product name is too long."),
    slug: productSlugSchema.optional().or(z.literal("")).transform((v) => v || undefined),
    stepLabel: z.string().trim().min(1, "Routine step is required.").max(64).default("Skincare"),
    description: z.string().trim().min(10, "Description must be at least 10 characters.").max(10_000),
    status: z.enum(PRODUCT_STATUS_VALUES).default("draft"),
    isFeatured: z.boolean().default(false),
    packStyle: z.enum(PACK_STYLE_VALUES).default("jar"),
    tint: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Tint must be a 6-digit hex colour.").default("#e5d6bb"),
    seoTitle: z.string().trim().max(160).nullable().optional().transform((v) => (v === "" ? null : v)),
    seoDescription: z.string().trim().max(320).nullable().optional().transform((v) => (v === "" ? null : v)),
    ingredients: productIngredientsSchema.nullable().optional(),
    howToUse: productHowToUseSchema.nullable().optional(),
    additionalInfo: productAdditionalInfoSchema,
    faqs: productFaqsSchema.nullable().optional(),
    categoryIds: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
    primaryCategoryId: z.string().trim().min(1).max(64).nullable().optional(),
    variants: z.array(adminVariantInputSchema).min(1, "At least one variant is required.").max(25),
    images: z.array(adminProductImageInputSchema).max(12).default([]),
  })
  .superRefine((data, ctx) => {
    const seenSkus = new Set<string>();
    data.variants.forEach((v, idx) => {
      const normalized = v.sku.toUpperCase();
      if (seenSkus.has(normalized)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate SKU "${v.sku}" in variants.`,
          path: ["variants", idx, "sku"],
        });
      }
      seenSkus.add(normalized);
    });

    if (data.status === "active" && !data.variants.some((v) => v.isActive)) {
      ctx.addIssue({
        code: "custom",
        message: "An active product must have at least one active variant.",
        path: ["variants"],
      });
    }
    if (data.status === "active" && data.categoryIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Assign at least one category before publishing a product as active.",
        path: ["categoryIds"],
      });
    }
  });

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(2, "Product name must be at least 2 characters.").max(180).optional(),
    slug: productSlugSchema.optional(),
    stepLabel: z.string().trim().min(1, "Routine step is required.").max(64).optional(),
    description: z.string().trim().min(10, "Description must be at least 10 characters.").max(10_000).optional(),
    status: z.enum(PRODUCT_STATUS_VALUES).optional(),
    isFeatured: z.boolean().optional(),
    packStyle: z.enum(PACK_STYLE_VALUES).optional(),
    tint: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Tint must be a 6-digit hex colour.").optional(),
    seoTitle: z.string().trim().max(160).nullable().optional().transform((v) => (v === "" ? null : v)),
    seoDescription: z.string().trim().max(320).nullable().optional().transform((v) => (v === "" ? null : v)),
    ingredients: productIngredientsSchema.nullable().optional(),
    howToUse: productHowToUseSchema.nullable().optional(),
    additionalInfo: productAdditionalInfoSchema,
    faqs: productFaqsSchema.nullable().optional(),
    categoryIds: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    primaryCategoryId: z.string().trim().min(1).max(64).nullable().optional(),
    variants: z.array(adminVariantInputSchema).min(1, "At least one variant is required.").max(25).optional(),
    images: z.array(adminProductImageInputSchema).max(12).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Provide at least one field to update.",
  })
  .superRefine((data, ctx) => {
    if (!data.variants) return;
    const seenSkus = new Set<string>();
    data.variants.forEach((v, idx) => {
      const normalized = v.sku.toUpperCase();
      if (seenSkus.has(normalized)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate SKU "${v.sku}" in variants.`,
          path: ["variants", idx, "sku"],
        });
      }
      seenSkus.add(normalized);
    });
  });

export const adminInventoryListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  stockStatus: z.enum(["all", "in_stock", "low_stock", "out_of_stock"]).default("all"),
  sort: z.enum(["updated_desc", "available_asc", "available_desc", "sku_asc"]).default("updated_desc"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const INVENTORY_ADJUSTMENT_REASONS = [
  "initial_stock",
  "manual_increase",
  "manual_decrease",
  "manual_correction",
] as const;

export const adjustInventorySchema = z
  .object({
    mode: z.enum(["increase", "decrease", "set"]),
    quantity: z.number().int("Quantity must be a whole number.").min(0, "Quantity cannot be negative.").max(1_000_000),
    reason: z.enum(INVENTORY_ADJUSTMENT_REASONS),
    note: z.string().trim().min(3, "A brief note (at least 3 characters) is required.").max(255, "Note is too long."),
  })
  .superRefine((data, ctx) => {
    if ((data.mode === "increase" || data.mode === "decrease") && data.quantity < 1) {
      ctx.addIssue({
        code: "custom",
        message: "Quantity must be at least 1 for increase or decrease.",
        path: ["quantity"],
      });
    }
  });

export const updateInventoryThresholdSchema = z.object({
  lowStockThreshold: z.number().int("Threshold must be a whole number.").min(0, "Threshold cannot be negative.").max(10_000),
});

export const inventoryMovementsQuerySchema = z.object({
  reasonGroup: z.enum(["all", "manual", "orders"]).default("all"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(15),
});

export const MEDIA_ALLOWED_FORMATS = ["jpg", "jpeg", "png", "webp", "avif"] as const;
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;

export const mediaListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  format: z.enum(["all", ...MEDIA_ALLOWED_FORMATS]).default("all"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export const mediaSignRequestSchema = z.object({
  filename: z.string().trim().min(1, "Filename is required.").max(255).optional(),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"], {
    message: "Only JPG, PNG, WebP, and AVIF images are allowed.",
  }),
  bytes: z
    .number()
    .int("File size must be a whole number of bytes.")
    .min(1, "File cannot be empty.")
    .max(MEDIA_MAX_BYTES, "Image exceeds the maximum allowed size of 5 MB."),
});

export const registerMediaAssetSchema = z.object({
  providerPublicId: z.string().trim().min(1, "Provider public ID is required.").max(255),
  version: z.coerce.number().int().positive("Invalid Cloudinary asset version."),
  signature: z.string().trim().min(1, "Cloudinary signature is required.").max(128),
  secureUrl: z.string().trim().url("Invalid secure URL.").max(512),
  resourceType: z.literal("image", { message: "Only image assets are supported." }),
  format: z.string().trim().min(1).max(16),
  width: z.coerce.number().int().min(1).max(20_000),
  height: z.coerce.number().int().min(1).max(20_000),
  bytes: z.coerce.number().int().min(1).max(MEDIA_MAX_BYTES, "Image exceeds the maximum allowed size of 5 MB."),
  altText: z
    .string()
    .trim()
    .max(255, "Alt text must be 255 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
});

export const updateMediaAssetSchema = z.object({
  altText: z
    .string()
    .trim()
    .max(255, "Alt text must be 255 characters or fewer.")
    .nullable()
    .transform((v) => (v === "" ? null : v)),
});

const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.");

export const adminOrderListQuerySchema = z
  .object({
    q: z.string().trim().max(100, "Search query must be 100 characters or fewer.").optional(),
    status: z.enum(["all", ...ORDER_STATUS_VALUES]).default("all"),
    paymentStatus: z.enum(["all", ...PAYMENT_STATUS_VALUES]).default("all"),
    dateFrom: dateOnlySchema.optional(),
    dateTo: dateOnlySchema.optional(),
    sort: z.enum(["created_desc", "created_asc", "total_desc", "total_asc"]).default("created_desc"),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .superRefine((data, ctx) => {
    if (data.dateFrom && data.dateTo && data.dateFrom > data.dateTo) {
      ctx.addIssue({
        code: "custom",
        message: "End date must be on or after start date.",
        path: ["dateTo"],
      });
    }
  });

export const updateAdminOrderStatusSchema = z.object({
  toStatus: z.enum(ORDER_STATUS_VALUES, {
    message: "Invalid target order status.",
  }),
  note: z
    .string()
    .trim()
    .max(255, "Note must be 255 characters or fewer.")
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
});

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const updateAdminOrderTrackingSchema = z.object({
  courierName: z
    .string()
    .trim()
    .min(1, "Courier name is required.")
    .max(120, "Courier name must be 120 characters or fewer."),
  trackingId: z
    .string()
    .trim()
    .min(1, "Tracking ID is required.")
    .max(120, "Tracking ID must be 120 characters or fewer."),
  trackingUrl: z
    .string()
    .trim()
    .max(500, "Tracking URL must be 500 characters or fewer.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || isValidHttpUrl(v), {
      message: "Tracking URL must be a valid http:// or https:// URL.",
    }),
  estimatedDeliveryDate: z
    .string()
    .trim()
    .max(32, "Estimated delivery date is invalid.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || isValidIsoDate(v), {
      message: "Estimated delivery date must be a valid YYYY-MM-DD date.",
    }),
});

export const adminOrderRecoverSchema = z.object({
  note: z
    .string()
    .trim()
    .max(255, "Note must be 255 characters or fewer.")
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
});

export const adminOrderRefundSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a refund reason (at least 3 characters).")
    .max(255, "Refund reason must be 255 characters or fewer."),
  expectedStatus: z.enum(ORDER_STATUS_VALUES).optional(),
});

export const createRazorpayOrderSchema = z.object({
  orderNumber: z.string().trim().min(4).max(32),
  trackingToken: z.string().trim().min(16).max(128).optional(),
});

export const verifyRazorpayPaymentSchema = z.object({
  orderNumber: z.string().trim().min(4).max(32),
  trackingToken: z.string().trim().min(16).max(128).optional(),
  razorpayOrderId: z.string().trim().min(4).max(128),
  razorpayPaymentId: z.string().trim().min(4).max(128),
  razorpaySignature: z.string().trim().min(16).max(256),
});

export const shippingStateCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((code) => VALID_STATE_CODES.has(code), "Please select a valid Indian state or union territory.");

export const adminShippingListQuerySchema = z.object({
  q: z.string().trim().max(80, "Search query must be 80 characters or fewer.").optional(),
  status: z.enum(["all", "active", "inactive", "unconfigured"]).default("all"),
});

const shippingChargePaiseSchema = z
  .number({ message: "Shipping charge must be a number." })
  .int("Shipping charge must be a whole number of paise.")
  .min(0, "Shipping charge cannot be negative.")
  .max(10_000_000, "Shipping charge cannot exceed ₹1,00,000.");

const freeOverPaiseSchema = z
  .number({ message: "Free shipping threshold must be a number." })
  .int("Free shipping threshold must be a whole number of paise.")
  .min(0, "Free shipping threshold cannot be negative.")
  .max(100_000_000, "Free shipping threshold cannot exceed ₹10,00,000.");

const estimatedDaysSchema = z
  .number({ message: "Estimated days must be a number." })
  .int("Estimated days must be a whole number.")
  .min(1, "Estimated days must be at least 1.")
  .max(60, "Estimated days must be 60 or fewer.");

export const upsertShippingRuleSchema = z
  .object({
    chargePaise: shippingChargePaiseSchema,
    freeOverPaise: freeOverPaiseSchema.nullable().optional().default(null),
    estimatedDaysMin: estimatedDaysSchema.nullable().optional().default(null),
    estimatedDaysMax: estimatedDaysSchema.nullable().optional().default(null),
    isActive: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.estimatedDaysMin !== null && data.estimatedDaysMax !== null && data.estimatedDaysMin > data.estimatedDaysMax) {
      ctx.addIssue({
        code: "custom",
        message: "Minimum delivery days cannot exceed maximum delivery days.",
        path: ["estimatedDaysMax"],
      });
    }
  });

export const patchShippingRuleSchema = z
  .object({
    chargePaise: shippingChargePaiseSchema.optional(),
    freeOverPaise: freeOverPaiseSchema.nullable().optional(),
    estimatedDaysMin: estimatedDaysSchema.nullable().optional(),
    estimatedDaysMax: estimatedDaysSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.chargePaise !== undefined ||
      data.freeOverPaise !== undefined ||
      data.estimatedDaysMin !== undefined ||
      data.estimatedDaysMax !== undefined ||
      data.isActive !== undefined,
    { message: "At least one field must be provided to update." },
  )
  .superRefine((data, ctx) => {
    if (
      data.estimatedDaysMin !== undefined &&
      data.estimatedDaysMax !== undefined &&
      data.estimatedDaysMin !== null &&
      data.estimatedDaysMax !== null &&
      data.estimatedDaysMin > data.estimatedDaysMax
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Minimum delivery days cannot exceed maximum delivery days.",
        path: ["estimatedDaysMax"],
      });
    }
  });

export const couponPublicIdSchema = z
  .string()
  .trim()
  .min(10, "Invalid coupon identifier.")
  .max(26, "Invalid coupon identifier.")
  .regex(/^[A-Za-z0-9]+$/, "Invalid coupon identifier.");

export const adminCouponListQuerySchema = z.object({
  q: z.string().trim().max(80, "Search query must be 80 characters or fewer.").optional(),
  status: z.enum(["all", "active", "inactive", "scheduled", "expired"]).default("all"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const couponCodeSchema = z
  .string()
  .trim()
  .min(2, "Coupon code must be at least 2 characters.")
  .max(64, "Coupon code must be 64 characters or fewer.")
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z0-9_-]+$/.test(v), "Coupon code can only contain letters, numbers, hyphens, and underscores.");

const couponDescriptionSchema = z
  .string()
  .trim()
  .max(255, "Description must be 255 characters or fewer.")
  .nullable()
  .optional()
  .transform((v) => (v === "" || v === undefined ? null : v));

const couponDateTimeSchema = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date/time format.")
  .nullable()
  .optional()
  .transform((v) => (v === "" || v === undefined ? null : v));

const paiseNonNegSchema = z
  .number({ message: "Amount must be a number." })
  .int("Amount must be a whole number of paise.")
  .min(0, "Amount cannot be negative.")
  .max(100_000_000, "Amount cannot exceed ₹10,00,000.");

const positiveLimitSchema = z
  .number({ message: "Limit must be a number." })
  .int("Limit must be a whole number.")
  .min(1, "Limit must be at least 1.")
  .max(1_000_000, "Limit cannot exceed 1,000,000.");

export const createAdminCouponSchema = z
  .object({
    code: couponCodeSchema,
    description: couponDescriptionSchema,
    discountType: z.enum(["percentage", "fixed"]),
    discountValue: z
      .number({ message: "Discount value must be a number." })
      .int("Discount value must be a whole number.")
      .min(1, "Discount value must be at least 1."),
    maxDiscountPaise: paiseNonNegSchema.nullable().optional().default(null),
    minOrderPaise: paiseNonNegSchema.optional().default(0),
    usageLimit: positiveLimitSchema.nullable().optional().default(null),
    perUserLimit: positiveLimitSchema.nullable().optional().default(null),
    startsAt: couponDateTimeSchema,
    expiresAt: couponDateTimeSchema,
    isActive: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === "percentage" && (data.discountValue < 1 || data.discountValue > 100)) {
      ctx.addIssue({
        code: "custom",
        message: "Percentage discount must be between 1 and 100.",
        path: ["discountValue"],
      });
    }
    if (data.discountType === "fixed" && data.discountValue > 100_000_000) {
      ctx.addIssue({
        code: "custom",
        message: "Fixed discount cannot exceed ₹10,00,000.",
        path: ["discountValue"],
      });
    }
    if (data.startsAt && data.expiresAt && new Date(data.startsAt).getTime() >= new Date(data.expiresAt).getTime()) {
      ctx.addIssue({
        code: "custom",
        message: "Start date must be earlier than expiry date.",
        path: ["expiresAt"],
      });
    }
  });

export const patchAdminCouponSchema = z
  .object({
    code: couponCodeSchema.optional(),
    description: z
      .string()
      .trim()
      .max(255, "Description must be 255 characters or fewer.")
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v)),
    discountType: z.enum(["percentage", "fixed"]).optional(),
    discountValue: z
      .number({ message: "Discount value must be a number." })
      .int("Discount value must be a whole number.")
      .min(1, "Discount value must be at least 1.")
      .optional(),
    maxDiscountPaise: paiseNonNegSchema.nullable().optional(),
    minOrderPaise: paiseNonNegSchema.optional(),
    usageLimit: positiveLimitSchema.nullable().optional(),
    perUserLimit: positiveLimitSchema.nullable().optional(),
    startsAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date/time format.")
      .nullable()
      .optional(),
    expiresAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date/time format.")
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.code !== undefined ||
      data.description !== undefined ||
      data.discountType !== undefined ||
      data.discountValue !== undefined ||
      data.maxDiscountPaise !== undefined ||
      data.minOrderPaise !== undefined ||
      data.usageLimit !== undefined ||
      data.perUserLimit !== undefined ||
      data.startsAt !== undefined ||
      data.expiresAt !== undefined ||
      data.isActive !== undefined,
    { message: "At least one field must be provided to update." },
  )
  .superRefine((data, ctx) => {
    if (data.discountType === "percentage" && data.discountValue !== undefined && (data.discountValue < 1 || data.discountValue > 100)) {
      ctx.addIssue({
        code: "custom",
        message: "Percentage discount must be between 1 and 100.",
        path: ["discountValue"],
      });
    }
    if (data.startsAt && data.expiresAt && new Date(data.startsAt).getTime() >= new Date(data.expiresAt).getTime()) {
      ctx.addIssue({
        code: "custom",
        message: "Start date must be earlier than expiry date.",
        path: ["expiresAt"],
      });
    }
  });

export const adminCustomerIdSchema = z
  .string()
  .trim()
  .regex(/^(reg_[0-9A-HJKMNP-TV-Z]{26}|gst_[A-Za-z0-9_-]{43})$/, "Invalid customer identifier.");

export const adminCustomerListQuerySchema = z.object({
  q: z.string().trim().max(100, "Search query must be 100 characters or fewer.").optional(),
  type: z.enum(["all", "registered", "guest"]).default("all"),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  sort: z.enum(["created_desc", "created_asc", "spent_desc", "orders_desc"]).default("created_desc"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const patchAdminCustomerStatusSchema = z.object({
  isActive: z.boolean({ message: "Account status (isActive) must be a boolean." }),
  reason: z.string().trim().max(255, "Reason must be 255 characters or fewer.").optional(),
});
