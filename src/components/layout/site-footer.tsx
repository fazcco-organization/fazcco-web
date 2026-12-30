import SiteFooterView from "@/components/layout/site-footer-view";
import { getSiteFooter } from "@/features/cms/site-config-service";
import { getStoreProfile } from "@/features/settings/service";

export default async function SiteFooter() {
  const [profile, footerConfig] = await Promise.all([getStoreProfile(), getSiteFooter()]);

  const activeGroups = footerConfig.linkGroups
    .filter((g) => g.enabled)
    .map((g) => ({
      ...g,
      links: g.links.filter((l) => l.enabled),
    }))
    .filter((g) => g.links.length > 0);

  return (
    <SiteFooterView
      profile={profile}
      description={footerConfig.description}
      copyrightNote={footerConfig.copyrightNote}
      showContactSection={footerConfig.showContactSection}
      showSocialLinks={footerConfig.showSocialLinks}
      activeGroups={activeGroups}
    />
  );
}
