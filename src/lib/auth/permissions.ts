import { AuthorizationError } from "@/lib/errors";

export const ADMIN_PERMISSIONS = [
  "dashboard:read",
  "orders:read",
  "orders:write",
  "orders:refund",
  "products:read",
  "products:write",
  "categories:write",
  "inventory:read",
  "inventory:write",
  "customers:read",
  "customers:write",
  "shipping:write",
  "coupons:write",
  "content:write",
  "reports:read",
  "settings:write",
  "admins:manage",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, readonly AdminPermission[]> = {
  super_admin: ADMIN_PERMISSIONS,
  store_manager: [
    "dashboard:read",
    "orders:read",
    "orders:write",
    "orders:refund",
    "products:read",
    "products:write",
    "categories:write",
    "inventory:read",
    "inventory:write",
    "customers:read",
    "customers:write",
    "shipping:write",
    "coupons:write",
    "content:write",
    "reports:read",
  ],
  order_fulfillment: ["dashboard:read", "orders:read", "orders:write", "inventory:read", "customers:read"],
};

export type AuthenticatedAdmin = {
  id: number;
  publicId: string;
  email: string;
  name: string;
  roleId: number;
  roleSlug: string;
  permissions: readonly AdminPermission[];
};

export function hasAdminPermission(admin: Pick<AuthenticatedAdmin, "roleSlug" | "permissions">, permission: AdminPermission): boolean {
  if (admin.roleSlug === "super_admin") return true;
  return admin.permissions.includes(permission);
}

export function assertAdminPermission(admin: Pick<AuthenticatedAdmin, "roleSlug" | "permissions">, permission: AdminPermission): void {
  if (!hasAdminPermission(admin, permission)) {
    throw new AuthorizationError(`Missing required permission: ${permission}`);
  }
}
