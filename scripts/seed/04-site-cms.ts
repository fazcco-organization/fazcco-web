import { eq } from "drizzle-orm";
import {
  DEFAULT_HOME_SECTIONS_CONFIG,
  DEFAULT_SITE_FOOTER_CONFIG,
  DEFAULT_SITE_NAVIGATION_CONFIG,
  HOME_SECTIONS_SETTINGS_KEY,
  SITE_FOOTER_SETTINGS_KEY,
  SITE_NAVIGATION_SETTINGS_KEY,
} from "../../src/features/cms/site-config";
import { siteSettings } from "../../src/lib/db/schema";
import { runWithTransaction, type FazccoDb } from "../../src/lib/db/tx";

export type SiteCmsSeedSummary = {
  settingsInserted: number;
  settingsSkipped: number;
};

/**
 * Idempotently seeds `home_sections`, `site_navigation`, and `site_footer` into `site_settings`.
 * Never overwrites existing admin-customized values.
 */
export async function seedSiteCms(db: FazccoDb): Promise<SiteCmsSeedSummary> {
  const entries = [
    { key: HOME_SECTIONS_SETTINGS_KEY, value: DEFAULT_HOME_SECTIONS_CONFIG },
    { key: SITE_NAVIGATION_SETTINGS_KEY, value: DEFAULT_SITE_NAVIGATION_CONFIG },
    { key: SITE_FOOTER_SETTINGS_KEY, value: DEFAULT_SITE_FOOTER_CONFIG },
  ];

  const summary: SiteCmsSeedSummary = { settingsInserted: 0, settingsSkipped: 0 };

  await runWithTransaction(db, async (tx) => {
    for (const entry of entries) {
      const existing = await tx
        .select({ key: siteSettings.key })
        .from(siteSettings)
        .where(eq(siteSettings.key, entry.key))
        .limit(1);

      if (existing[0]) {
        summary.settingsSkipped++;
        continue;
      }

      await tx.insert(siteSettings).values({
        key: entry.key,
        valueJson: JSON.stringify(entry.value),
      });
      summary.settingsInserted++;
    }
  });

  return summary;
}
