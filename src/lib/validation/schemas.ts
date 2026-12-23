import { z } from "zod";
import { INDIA_STATES } from "@/config/india-states";
import { MAX_LINE_QUANTITY } from "@/config/site";

const VALID_STATE_CODES = new Set<string>(INDIA_STATES.map(([code]) => code));

export const emailSchema = z.string().trim().email("Please enter a valid email address.").max(255).transform((v) => v.toLowerCase());

export const passwordSchema = z.string().min(8, "Password must be at least 8 characters.").max(128, "Password is too long.");

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+\s-]{10,15}$/, "Please enter a valid 10-digit mobile number.");

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  email: emailSchema,
  password: passwordSchema,
  phone: phoneSchema.optional().or(z.literal("")).transform((v) => v || undefined),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required.").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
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

export const shippingAddressSchema = z.object({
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

export const createOrderSchema = z.object({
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
