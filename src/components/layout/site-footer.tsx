import Link from "next/link";
import BrandLogo, { BrandWordmark } from "@/components/ui/brand-logo";
import { getSiteFooter } from "@/features/cms/site-config-service";
import { getStoreProfile } from "@/features/settings/service";
import { formatPhoneHref } from "@/features/settings/store-profile";

function Column({
  title,
  links,
}: {
  title: string;
  links: { id: string; href: string; label: string; isExternal: boolean }[];
}) {
  return (
    <nav aria-label={title}>
      <h2 className="text-xs font-semibold uppercase tracking-[.2em]">{title}</h2>
      <ul className="mt-2">
        {links.map((l) => (
          <li key={l.id}>
            {l.isExternal ? (
              <a
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-sm hover:underline"
              >
                {l.label}
              </a>
            ) : (
              <Link href={l.href} className="inline-flex min-h-11 items-center text-sm hover:underline">
                {l.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default async function SiteFooter() {
  const [profile, footerConfig] = await Promise.all([getStoreProfile(), getSiteFooter()]);

  const activeGroups = footerConfig.linkGroups
    .filter((g) => g.enabled)
    .map((g) => ({
      ...g,
      links: g.links.filter((l) => l.enabled),
    }))
    .filter((g) => g.links.length > 0);

  const socialEntries = footerConfig.showSocialLinks
    ? [
        profile.socialLinks.instagram ? { label: "Instagram", href: profile.socialLinks.instagram } : null,
        profile.socialLinks.facebook ? { label: "Facebook", href: profile.socialLinks.facebook } : null,
        profile.socialLinks.youtube ? { label: "YouTube", href: profile.socialLinks.youtube } : null,
      ].filter((x): x is { label: string; href: string } => x !== null)
    : [];

  return (
    <footer className="bg-mist text-olive">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-8 sm:px-10 sm:py-10 lg:px-[8.3%]">
        <Link href="/" aria-label={`${profile.businessName} home`} className="inline-flex min-h-11 items-center">
          <BrandLogo orientation="horizontal" size="lg" />
        </Link>
        <p className="mt-1 text-sm">{footerConfig.description}</p>
        <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 sm:gap-x-10">
          {activeGroups.map((group) => (
            <Column key={group.id} title={group.title} links={group.links} />
          ))}

          {footerConfig.showContactSection && (
            <div className="col-span-2 sm:col-span-3 lg:col-span-1">
              <h2 className="text-xs font-semibold uppercase tracking-[.2em]">Customer Care</h2>
              <ul className="mt-2 space-y-1 text-sm">
                <li>
                  <a href={`mailto:${profile.supportEmail}`} className="inline-flex min-h-11 items-center hover:underline">
                    {profile.supportEmail}
                  </a>
                </li>
                <li>
                  <a href={formatPhoneHref(profile.supportPhone)} className="inline-flex min-h-11 items-center hover:underline">
                    {profile.supportPhone}
                  </a>
                </li>
                <li className="pt-1 leading-6 text-olive/90">{profile.businessAddress}</li>
                <li>
                  <a
                    href={profile.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center underline hover:text-ink"
                  >
                    Directions on Google Maps
                  </a>
                </li>
                {socialEntries.length > 0 && (
                  <li className="flex flex-wrap gap-x-4 pt-1">
                    {socialEntries.map((item) => (
                      <a
                        key={item.label}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center underline hover:text-ink"
                      >
                        {item.label}
                      </a>
                    ))}
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>
        <p className="mt-8 text-xs">
          © {new Date().getFullYear()} <BrandWordmark />. {footerConfig.copyrightNote}
        </p>
      </div>
    </footer>
  );
}
