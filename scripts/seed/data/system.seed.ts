import { DEFAULT_STORE_PROFILE, STORE_PROFILE_SETTINGS_KEY } from "../../../src/features/settings/store-profile";
import { ADMIN_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, type AdminPermission } from "../../../src/lib/auth/permissions";

export type SeedRole = {
  slug: keyof typeof DEFAULT_ROLE_PERMISSIONS;
  name: string;
  description: string;
  permissions: readonly AdminPermission[];
};

/**
 * Exact system RBAC roles derived from `src/lib/auth/permissions.ts`.
 * No arbitrary roles or permissions are added.
 */
export const SYSTEM_ROLES: readonly SeedRole[] = [
  {
    slug: "super_admin",
    name: "Super Admin",
    description: "Full access to all store administration modules, settings, and admin user management.",
    permissions: DEFAULT_ROLE_PERMISSIONS.super_admin!,
  },
  {
    slug: "store_manager",
    name: "Store Manager",
    description: "Manages catalog, inventory, orders, customers, shipping, coupons, content, and reports.",
    permissions: DEFAULT_ROLE_PERMISSIONS.store_manager!,
  },
  {
    slug: "order_fulfillment",
    name: "Order Fulfillment",
    description: "Reads and updates orders, checks inventory, and views customer order details.",
    permissions: DEFAULT_ROLE_PERMISSIONS.order_fulfillment!,
  },
] as const;

export const ALLOWED_PERMISSION_SET = new Set<string>(ADMIN_PERMISSIONS);

/**
 * Initial `site_settings` record using confirmed official FAZCCO business details.
 * Optional fields (`whatsapp`, `supportHours`, `socialLinks`, `gstin`) remain null until supplied.
 *
 * NOTE on `tax_config`: `getTaxConfig()` in `src/features/cart/service.ts` safely falls back to
 * `{ mode: "inclusive", rateBps: 0 }` when no `tax_config` row exists, so we intentionally do NOT
 * persist an unconfirmed zero-GST policy into `site_settings` until GST rules are formally decided.
 */
export const INITIAL_SITE_SETTINGS = [
  {
    key: STORE_PROFILE_SETTINGS_KEY,
    value: DEFAULT_STORE_PROFILE,
  },
] as const;
