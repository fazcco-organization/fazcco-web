import "server-only";

import { eq } from "drizzle-orm";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import {
  DEFAULT_STORE_PROFILE,
  parseStoreProfileJson,
  STORE_PROFILE_CACHE_TAG,
  STORE_PROFILE_SETTINGS_KEY,
  storeProfileInputSchema,
  type StoreProfile,
  type StoreProfileInput,
} from "@/features/settings/store-profile";
import type { AuthenticatedAdmin } from "@/lib/auth/permissions";
import { classifyDbError, getDb, isDatabaseConfigured } from "@/lib/db";
import { adminUsers, siteSettings } from "@/lib/db/schema";
import { runWithTransaction } from "@/lib/db/tx";

export type AdminStoreProfileResult = {
  profile: StoreProfile;
  updatedAt: string | null;
  updatedByAdminName: string | null;
  isPersisted: boolean;
};

export async function readStoreProfileUncached(): Promise<StoreProfile> {
  if (!isDatabaseConfigured()) {
    return DEFAULT_STORE_PROFILE;
  }

  try {
    const db = getDb();
    const rows = await db
      .select({ valueJson: siteSettings.valueJson })
      .from(siteSettings)
      .where(eq(siteSettings.key, STORE_PROFILE_SETTINGS_KEY))
      .limit(1);

    return parseStoreProfileJson(rows[0]?.valueJson);
  } catch (err) {
    const kind = classifyDbError(err);
    console.warn(`[settings] Failed to read store_profile (${kind}); using confirmed defaults.`);
    return DEFAULT_STORE_PROFILE;
  }
}

const getCachedStoreProfile = unstable_cache(
  readStoreProfileUncached,
  ["fazcco-store-profile"],
  {
    tags: [STORE_PROFILE_CACHE_TAG],
    revalidate: 300,
  },
);

/**
 * Centralized, cached server reader for official FAZCCO business details.
 * Never exposes database errors or secrets; falls back to confirmed defaults if DB is unavailable.
 */
export async function getStoreProfile(): Promise<StoreProfile> {
  try {
    return await getCachedStoreProfile();
  } catch {
    return readStoreProfileUncached();
  }
}

export async function getAdminStoreProfile(): Promise<AdminStoreProfileResult> {
  if (!isDatabaseConfigured()) {
    return {
      profile: DEFAULT_STORE_PROFILE,
      updatedAt: null,
      updatedByAdminName: null,
      isPersisted: false,
    };
  }

  const db = getDb();
  const rows = await db
    .select({
      valueJson: siteSettings.valueJson,
      updatedAt: siteSettings.updatedAt,
      updatedByAdminName: adminUsers.name,
    })
    .from(siteSettings)
    .leftJoin(adminUsers, eq(siteSettings.updatedByAdminId, adminUsers.id))
    .where(eq(siteSettings.key, STORE_PROFILE_SETTINGS_KEY))
    .limit(1);

  const row = rows[0];
  return {
    profile: parseStoreProfileJson(row?.valueJson),
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    updatedByAdminName: row?.updatedByAdminName ?? null,
    isPersisted: Boolean(row),
  };
}

export async function updateStoreProfile(
  rawInput: StoreProfileInput,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<AdminStoreProfileResult> {
  const validated = storeProfileInputSchema.parse(rawInput);
  const nextProfile: StoreProfile = {
    ...validated,
    currency: "INR",
  };
  const serialized = JSON.stringify(nextProfile);

  const db = getDb();
  let updatedAtIso = new Date().toISOString();

  await runWithTransaction(db, async (tx) => {
    const existing = await tx
      .select({ key: siteSettings.key })
      .from(siteSettings)
      .where(eq(siteSettings.key, STORE_PROFILE_SETTINGS_KEY))
      .limit(1);

    if (existing[0]) {
      await tx
        .update(siteSettings)
        .set({
          valueJson: serialized,
          updatedByAdminId: admin.id,
        })
        .where(eq(siteSettings.key, STORE_PROFILE_SETTINGS_KEY));
    } else {
      await tx.insert(siteSettings).values({
        key: STORE_PROFILE_SETTINGS_KEY,
        valueJson: serialized,
        updatedByAdminId: admin.id,
      });
    }

    const updatedRows = await tx
      .select({ updatedAt: siteSettings.updatedAt })
      .from(siteSettings)
      .where(eq(siteSettings.key, STORE_PROFILE_SETTINGS_KEY))
      .limit(1);

    if (updatedRows[0]?.updatedAt) {
      updatedAtIso = updatedRows[0].updatedAt.toISOString();
    }

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: admin.publicId,
      action: "settings.store_profile.update",
      entityType: "site_settings",
      entityId: STORE_PROFILE_SETTINGS_KEY,
      metadata: {
        businessName: nextProfile.businessName,
        websiteUrl: nextProfile.websiteUrl,
        supportEmail: nextProfile.supportEmail,
        supportPhone: nextProfile.supportPhone,
        hasWhatsapp: Boolean(nextProfile.whatsapp),
        hasSupportHours: Boolean(nextProfile.supportHours),
        hasGstin: Boolean(nextProfile.gstin),
      },
      ip: meta.ip,
    });
  });

  try {
    revalidateTag(STORE_PROFILE_CACHE_TAG, { expire: 0 });
    revalidatePath("/", "layout");
    revalidatePath("/contact");
    revalidatePath("/forgot-password");
  } catch {
    // No-op when invoked outside Next.js request context (e.g. unit tests)
  }

  return {
    profile: nextProfile,
    updatedAt: updatedAtIso,
    updatedByAdminName: admin.name,
    isPersisted: true,
  };
}
