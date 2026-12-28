import "server-only";
import { z } from "zod";
import { resolveSiteUrl } from "@/config/site";

const boolFlag = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const positiveInt = (fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return fallback;
      const n = Number.parseInt(v, 10);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, n));
    });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_SITE_URL: z.string().optional(),
  USE_DEV_FIXTURES: boolFlag,
  ADMIN_SHELL_PREVIEW: boolFlag,

  DB_HOST: z.string().trim().optional(),
  DB_PORT: positiveInt(4000, 1, 65535),
  DB_USERNAME: z.string().trim().optional(),
  DB_PASSWORD: z.string().optional(),
  DB_DATABASE: z.string().trim().optional(),
  DB_SSL: z.enum(["true", "false", "require", "verify_identity", ""]).optional(),
  DB_SSL_CA_PATH: z.string().trim().optional(),
  DB_POOL_SIZE: positiveInt(0, 0, 50),
  DB_CONNECT_TIMEOUT_MS: positiveInt(10_000, 1_000, 60_000),

  SESSION_COOKIE_NAME: z.string().trim().min(1).default("fazcco_session"),
  ADMIN_SESSION_COOKIE_NAME: z.string().trim().min(1).default("fazcco_admin_session"),
  GUEST_CART_COOKIE_NAME: z.string().trim().min(1).default("fazcco_cart"),
  SESSION_TTL_DAYS: positiveInt(30, 1, 90),
  ADMIN_SESSION_TTL_HOURS: positiveInt(12, 1, 72),
  ORDER_RESERVATION_TTL_MINUTES: positiveInt(20, 5, 120),

  CRON_SECRET: z.string().trim().optional(),

  CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
  CLOUDINARY_API_KEY: z.string().trim().optional(),
  CLOUDINARY_API_SECRET: z.string().trim().optional(),

  RAZORPAY_KEY_ID: z.string().trim().optional(),
  RAZORPAY_KEY_SECRET: z.string().trim().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional(),
  NEXT_PUBLIC_RAZORPAY_KEY_ID: z.string().trim().optional(),
  BREVO_API_KEY: z.string().trim().optional(),
  BREVO_SENDER_EMAIL: z.string().trim().optional(),
  BREVO_SENDER_NAME: z.string().trim().default("FAZCCO"),
  CONTACT_RECIPIENT_EMAIL: z.string().trim().optional(),
});

export type ServerEnv = z.infer<typeof envSchema>;

/** Reads and validates environment variables lazily at call time (safe during static builds). */
export function getServerEnv(): ServerEnv {
  return envSchema.parse(process.env);
}

/**
 * Resolves and validates the canonical site URL for customer-facing links and emails.
 * In production, never falls back to localhost and rejects loopback or non-HTTPS origins.
 */
export function getCanonicalSiteUrl(raw?: string): string {
  const candidate = raw ?? getServerEnv().NEXT_PUBLIC_SITE_URL;
  return resolveSiteUrl(candidate, { requireCanonical: isProduction() });
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Fixtures are strictly development-only. Even if USE_DEV_FIXTURES=true is accidentally
 * set in production, production will NEVER fall back to fixture products.
 */
export function areDevFixturesAllowed(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.USE_DEV_FIXTURES === "true";
}

export function isRazorpayConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.NEXT_PUBLIC_RAZORPAY_KEY_ID);
}

export function isRazorpayWebhookConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.RAZORPAY_WEBHOOK_SECRET);
}

export function isContactEmailConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL && (env.CONTACT_RECIPIENT_EMAIL || env.BREVO_SENDER_EMAIL));
}

export function isOrderEmailConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);
}
