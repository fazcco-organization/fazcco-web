import type { AdminPermission, AuthenticatedAdmin } from "@/lib/auth/permissions";

/**
 * Client-safe permission check helper (mirrors `hasAdminPermission` in `permissions.ts`
 * without importing server-only error classes or DB dependencies).
 */
export function canAccessPermissions(
  admin: Pick<AuthenticatedAdmin, "roleSlug" | "permissions">,
  requiredAny: readonly AdminPermission[],
): boolean {
  if (admin.roleSlug === "super_admin") return true;
  return requiredAny.some((perm) => admin.permissions.includes(perm));
}
