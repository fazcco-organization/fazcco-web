import "server-only";

import { eq } from "drizzle-orm";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import {
  DEFAULT_HOME_SECTIONS_CONFIG,
  DEFAULT_SITE_FOOTER_CONFIG,
  DEFAULT_SITE_NAVIGATION_CONFIG,
  FOOTER_CMS_CACHE_TAG,
  HOME_CMS_CACHE_TAG,
  HOME_SECTIONS_SETTINGS_KEY,
  homeSectionsConfigSchema,
  NAVIGATION_CMS_CACHE_TAG,
  parseHomeSectionsJson,
  parseSiteFooterJson,
  parseSiteNavigationJson,
  SITE_FOOTER_SETTINGS_KEY,
  SITE_NAVIGATION_SETTINGS_KEY,
  siteFooterConfigSchema,
  siteNavigationConfigSchema,
  type HomeSectionsConfig,
  type SiteFooterConfig,
  type SiteNavigationConfig,
} from "@/features/cms/site-config";
import type { AuthenticatedAdmin } from "@/lib/auth/permissions";
import { classifyDbError, getDb, isDatabaseConfigured } from "@/lib/db";
import { siteSettings } from "@/lib/db/schema";
import { runWithTransaction, type FazccoDb } from "@/lib/db/tx";

async function readSettingUncached<T>(
  key: string,
  parser: (raw: string | null | undefined) => T,
  fallback: T,
): Promise<T> {
  if (!isDatabaseConfigured()) {
    return fallback;
  }
  try {
    const db = getDb();
    const rows = await db
      .select({ valueJson: siteSettings.valueJson })
      .from(siteSettings)
      .where(eq(siteSettings.key, key))
      .limit(1);
    return parser(rows[0]?.valueJson);
  } catch (err) {
    const kind = classifyDbError(err);
    console.warn(`[cms-site] Failed to read "${key}" (${kind}); using safe defaults.`);
    return fallback;
  }
}

export async function readHomeSectionsUncached(): Promise<HomeSectionsConfig> {
  return readSettingUncached(
    HOME_SECTIONS_SETTINGS_KEY,
    parseHomeSectionsJson,
    DEFAULT_HOME_SECTIONS_CONFIG,
  );
}

export async function readSiteNavigationUncached(): Promise<SiteNavigationConfig> {
  return readSettingUncached(
    SITE_NAVIGATION_SETTINGS_KEY,
    parseSiteNavigationJson,
    DEFAULT_SITE_NAVIGATION_CONFIG,
  );
}

export async function readSiteFooterUncached(): Promise<SiteFooterConfig> {
  return readSettingUncached(
    SITE_FOOTER_SETTINGS_KEY,
    parseSiteFooterJson,
    DEFAULT_SITE_FOOTER_CONFIG,
  );
}

const getCachedHomeSections = unstable_cache(
  readHomeSectionsUncached,
  ["fazcco-home-sections"],
  { tags: [HOME_CMS_CACHE_TAG], revalidate: 300 },
);

const getCachedSiteNavigation = unstable_cache(
  readSiteNavigationUncached,
  ["fazcco-site-navigation"],
  { tags: [NAVIGATION_CMS_CACHE_TAG], revalidate: 300 },
);

const getCachedSiteFooter = unstable_cache(
  readSiteFooterUncached,
  ["fazcco-site-footer"],
  { tags: [FOOTER_CMS_CACHE_TAG], revalidate: 300 },
);

export async function getHomeSections(): Promise<HomeSectionsConfig> {
  try {
    return await getCachedHomeSections();
  } catch {
    return readHomeSectionsUncached();
  }
}

export async function getSiteNavigation(): Promise<SiteNavigationConfig> {
  try {
    return await getCachedSiteNavigation();
  } catch {
    return readSiteNavigationUncached();
  }
}

export async function getSiteFooter(): Promise<SiteFooterConfig> {
  try {
    return await getCachedSiteFooter();
  } catch {
    return readSiteFooterUncached();
  }
}

export type AdminSiteCmsBundle = {
  homeSections: HomeSectionsConfig;
  navigation: SiteNavigationConfig;
  footer: SiteFooterConfig;
};

export async function getAdminSiteCmsBundle(): Promise<AdminSiteCmsBundle> {
  const [homeSections, navigation, footer] = await Promise.all([
    readHomeSectionsUncached(),
    readSiteNavigationUncached(),
    readSiteFooterUncached(),
  ]);
  return { homeSections, navigation, footer };
}

async function upsertSettingWithAudit(opts: {
  key: string;
  serialized: string;
  action: string;
  metadata: Record<string, unknown>;
  admin: AuthenticatedAdmin;
  ip?: string | null;
}): Promise<void> {
  const db = getDb();
  await runWithTransaction(db, async (tx) => {
    const existing = await tx
      .select({ key: siteSettings.key })
      .from(siteSettings)
      .where(eq(siteSettings.key, opts.key))
      .limit(1);

    if (existing[0]) {
      await tx
        .update(siteSettings)
        .set({
          valueJson: opts.serialized,
          updatedByAdminId: opts.admin.id,
        })
        .where(eq(siteSettings.key, opts.key));
    } else {
      await tx.insert(siteSettings).values({
        key: opts.key,
        valueJson: opts.serialized,
        updatedByAdminId: opts.admin.id,
      });
    }

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: opts.admin.publicId,
      action: opts.action,
      entityType: "site_settings",
      entityId: opts.key,
      metadata: opts.metadata,
      ip: opts.ip,
    });
  });
}

export function invalidateSiteCmsCache(tag: string, paths: string[]) {
  try {
    revalidateTag(tag, { expire: 0 });
    for (const path of paths) {
      revalidatePath(path, path === "/" ? "layout" : undefined);
    }
  } catch {
    // No-op outside Next.js request context (e.g. unit tests)
  }
}

export async function updateHomeSections(
  rawInput: HomeSectionsConfig,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<HomeSectionsConfig> {
  const validated = homeSectionsConfigSchema.parse(rawInput);
  const normalized: HomeSectionsConfig = {
    sections: [...validated.sections]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s, idx) => ({ ...s, sortOrder: idx + 1 })),
  };

  await upsertSettingWithAudit({
    key: HOME_SECTIONS_SETTINGS_KEY,
    serialized: JSON.stringify(normalized),
    action: "cms.home_sections.update",
    metadata: {
      enabledSections: normalized.sections.filter((s) => s.enabled).map((s) => s.id),
    },
    admin,
    ip: meta.ip,
  });

  invalidateSiteCmsCache(HOME_CMS_CACHE_TAG, ["/"]);
  return normalized;
}

export async function updateSiteNavigation(
  rawInput: SiteNavigationConfig,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<SiteNavigationConfig> {
  const validated = siteNavigationConfigSchema.parse(rawInput);
  const normalized: SiteNavigationConfig = {
    headerLinks: [...validated.headerLinks]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item, idx) => ({ ...item, sortOrder: idx + 1 })),
  };

  await upsertSettingWithAudit({
    key: SITE_NAVIGATION_SETTINGS_KEY,
    serialized: JSON.stringify(normalized),
    action: "cms.site_navigation.update",
    metadata: {
      totalLinks: normalized.headerLinks.length,
      enabledLinks: normalized.headerLinks.filter((l) => l.enabled).length,
    },
    admin,
    ip: meta.ip,
  });

  invalidateSiteCmsCache(NAVIGATION_CMS_CACHE_TAG, ["/"]);
  return normalized;
}

export async function updateSiteFooter(
  rawInput: SiteFooterConfig,
  admin: AuthenticatedAdmin,
  meta: { ip?: string | null } = {},
): Promise<SiteFooterConfig> {
  const validated = siteFooterConfigSchema.parse(rawInput);
  const normalized: SiteFooterConfig = {
    ...validated,
    linkGroups: [...validated.linkGroups]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((g, idx) => ({ ...g, sortOrder: idx + 1 })),
  };

  await upsertSettingWithAudit({
    key: SITE_FOOTER_SETTINGS_KEY,
    serialized: JSON.stringify(normalized),
    action: "cms.site_footer.update",
    metadata: {
      groupCount: normalized.linkGroups.length,
      showContactSection: normalized.showContactSection,
      showSocialLinks: normalized.showSocialLinks,
    },
    admin,
    ip: meta.ip,
  });

  invalidateSiteCmsCache(FOOTER_CMS_CACHE_TAG, ["/"]);
  return normalized;
}

export async function seedSiteCmsSettings(
  db: FazccoDb,
): Promise<{ inserted: number; skipped: number }> {
  const entries = [
    { key: HOME_SECTIONS_SETTINGS_KEY, value: DEFAULT_HOME_SECTIONS_CONFIG },
    { key: SITE_NAVIGATION_SETTINGS_KEY, value: DEFAULT_SITE_NAVIGATION_CONFIG },
    { key: SITE_FOOTER_SETTINGS_KEY, value: DEFAULT_SITE_FOOTER_CONFIG },
  ];

  let inserted = 0;
  let skipped = 0;

  await runWithTransaction(db, async (tx) => {
    for (const entry of entries) {
      const existing = await tx
        .select({ key: siteSettings.key })
        .from(siteSettings)
        .where(eq(siteSettings.key, entry.key))
        .limit(1);
      if (existing[0]) {
        skipped++;
        continue;
      }
      await tx.insert(siteSettings).values({
        key: entry.key,
        valueJson: JSON.stringify(entry.value),
      });
      inserted++;
    }
  });

  return { inserted, skipped };
}
