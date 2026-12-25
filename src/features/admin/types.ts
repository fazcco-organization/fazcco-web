import type { AdminPermission, AuthenticatedAdmin } from "@/lib/auth/permissions";

export type SafeAdminDto = {
  publicId: string;
  email: string;
  name: string;
  roleSlug: string;
  permissions: readonly AdminPermission[];
};

export function toSafeAdminDto(admin: AuthenticatedAdmin): SafeAdminDto {
  return {
    publicId: admin.publicId,
    email: admin.email,
    name: admin.name,
    roleSlug: admin.roleSlug,
    permissions: admin.permissions,
  };
}
