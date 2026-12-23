import { eq } from "drizzle-orm";
import { runWithTransaction, type FazccoDb } from "../../src/lib/db/tx";
import { rolePermissions, roles, siteSettings } from "../../src/lib/db/schema";
import { ALLOWED_PERMISSION_SET, INITIAL_SITE_SETTINGS, SYSTEM_ROLES } from "./data/system.seed";

export type SystemSeedSummary = {
  rolesInserted: number;
  rolesSkipped: number;
  permissionsInserted: number;
  permissionsSkipped: number;
  settingsInserted: number;
  settingsSkipped: number;
};

/**
 * Idempotently seeds system roles, role permissions, and confirmed initial site settings.
 * - Runs inside a transaction in FK-safe order (`roles` -> `role_permissions`, `site_settings`).
 * - Never deletes or overwrites existing roles, permissions, or admin-edited site settings.
 */
export async function seedSystem(db: FazccoDb): Promise<SystemSeedSummary> {
  const summary: SystemSeedSummary = {
    rolesInserted: 0,
    rolesSkipped: 0,
    permissionsInserted: 0,
    permissionsSkipped: 0,
    settingsInserted: 0,
    settingsSkipped: 0,
  };

  await runWithTransaction(db, async (tx) => {
    for (const roleDef of SYSTEM_ROLES) {
      const existingRoleRows = await tx.select().from(roles).where(eq(roles.slug, roleDef.slug)).limit(1);
      let roleId = existingRoleRows[0]?.id;

      if (roleId === undefined) {
        const inserted = await tx
          .insert(roles)
          .values({ slug: roleDef.slug, name: roleDef.name, description: roleDef.description })
          .$returningId();
        roleId = inserted[0]!.id;
        summary.rolesInserted++;
      } else {
        summary.rolesSkipped++;
      }

      const existingPerms = await tx
        .select({ permission: rolePermissions.permission })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId));
      const existingSet = new Set(existingPerms.map((p) => p.permission));

      for (const perm of roleDef.permissions) {
        if (!ALLOWED_PERMISSION_SET.has(perm)) {
          throw new Error(`Refusing to seed unrecognized permission "${perm}".`);
        }
        if (existingSet.has(perm)) {
          summary.permissionsSkipped++;
          continue;
        }
        await tx.insert(rolePermissions).values({ roleId, permission: perm });
        summary.permissionsInserted++;
      }
    }

    for (const setting of INITIAL_SITE_SETTINGS) {
      const existingSetting = await tx.select({ key: siteSettings.key }).from(siteSettings).where(eq(siteSettings.key, setting.key)).limit(1);
      if (existingSetting[0]) {
        summary.settingsSkipped++;
        continue;
      }
      await tx.insert(siteSettings).values({
        key: setting.key,
        valueJson: JSON.stringify(setting.value),
      });
      summary.settingsInserted++;
    }
  });

  return summary;
}
