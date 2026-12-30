import Link from "next/link";
import BrandLogo, { BrandWordmark } from "@/components/ui/brand-logo";
import Icon from "@/components/ui/icon";
import type { FooterLinkGroup } from "@/features/cms/site-config";
import { formatPhoneHref, formatWhatsappHref, type StoreProfile } from "@/features/settings/store-profile";

type FooterViewProps = {
  profile: StoreProfile;
  description: string;
  copyrightNote: string;
  showContactSection: boolean;
  showSocialLinks: boolean;
  activeGroups: FooterLinkGroup[];
};

function DesktopColumn({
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

function WhatsappGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-5.1A8.5 8.5 0 1 1 21 11.5Z" />
      <path d="M9.4 9.2c.2-.4.4-.4.6-.4h.5c.2 0 .4.1.5.4l.6 1.5c.1.2 0 .4-.1.6l-.4.5c-.1.1-.2.3-.1.5.3.6.9 1.3 1.6 1.7.2.1.4.1.5-.1l.6-.7c.2-.2.4-.2.6-.1l1.4.7c.2.1.3.3.3.5 0 .6-.4 1.2-1 1.4-.6.2-1.5.1-2.5-.3-1.4-.6-2.7-1.8-3.6-3.2-.5-.8-.8-1.6-.8-2.3 0-.5.2-1 .5-1.4Z" />
    </svg>
  );
}

export default function SiteFooterView({
  profile,
  description,
  copyrightNote,
  showContactSection,
  showSocialLinks,
  activeGroups,
}: FooterViewProps) {
  const socialEntries = showSocialLinks
    ? [
        profile.socialLinks.instagram ? { label: "Instagram", href: profile.socialLinks.instagram } : null,
        profile.socialLinks.facebook ? { label: "Facebook", href: profile.socialLinks.facebook } : null,
        profile.socialLinks.youtube ? { label: "YouTube", href: profile.socialLinks.youtube } : null,
      ].filter((x): x is { label: string; href: string } => x !== null)
    : [];

  const whatsappBase = formatWhatsappHref(profile.whatsapp ?? profile.supportPhone);
  const whatsappHref = whatsappBase
    ? `${whatsappBase}?text=${encodeURIComponent(`Hi ${profile.businessName}, I have a question about my order.`)}`
    : null;

  return (
    <footer className="border-t border-ink/10 bg-white text-ink md:border-t-0 md:bg-mist md:text-olive">
      <div className="mx-auto w-full max-w-[1440px] px-5 pt-7 pb-16 sm:px-10 md:py-10 lg:px-[8.3%]">
        {/* Mobile Layout */}
        <div className="md:hidden">
          <div className="space-y-3 pb-5">
            <Link href="/" aria-label={`${profile.businessName} home`} className="inline-flex min-h-11 items-center">
              <BrandLogo orientation="horizontal" size="md" />
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-ink/75">{description}</p>

            {whatsappHref && (
              <div className="pt-1">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Chat with FAZCCO customer support on WhatsApp"
                  className="inline-flex min-h-11 items-center gap-2 border border-olive/30 bg-paper px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-olive transition-colors hover:bg-olive hover:text-white"
                >
                  <WhatsappGlyph />
                  <span>Chat on WhatsApp</span>
                </a>
              </div>
            )}
          </div>

          <div className="divide-y divide-ink/15 border-y border-ink/15">
            {activeGroups.map((group) => (
              <details key={group.id} className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-ink [&::-webkit-details-marker]:hidden">
                  <span>{group.title}</span>
                  <Icon
                    name="chevron"
                    className="size-4 shrink-0 rotate-90 text-ink/70 transition-transform group-open:-rotate-90"
                  />
                </summary>
                <nav aria-label={group.title} className="pb-3 pt-1">
                  <ul className="space-y-0.5">
                    {group.links.map((l) => (
                      <li key={l.id}>
                        {l.isExternal ? (
                          <a
                            href={l.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-h-11 items-center text-sm text-ink/85 hover:underline"
                          >
                            {l.label}
                          </a>
                        ) : (
                          <Link
                            href={l.href}
                            className="flex min-h-11 items-center text-sm text-ink/85 hover:underline"
                          >
                            {l.label}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </nav>
              </details>
            ))}

            {showContactSection && (
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-ink [&::-webkit-details-marker]:hidden">
                  <span>Customer Care</span>
                  <Icon
                    name="chevron"
                    className="size-4 shrink-0 rotate-90 text-ink/70 transition-transform group-open:-rotate-90"
                  />
                </summary>
                <ul className="space-y-1 pb-4 pt-1 text-sm text-ink/85">
                  <li>
                    <a
                      href={`mailto:${profile.supportEmail}`}
                      className="flex min-h-11 items-center hover:underline"
                    >
                      {profile.supportEmail}
                    </a>
                  </li>
                  <li>
                    <a
                      href={formatPhoneHref(profile.supportPhone)}
                      className="flex min-h-11 items-center hover:underline"
                    >
                      {profile.supportPhone}
                    </a>
                  </li>
                  <li className="py-1 text-xs leading-5 text-ink/70">{profile.businessAddress}</li>
                  <li>
                    <a
                      href={profile.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-h-11 items-center underline hover:text-olive"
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
                          className="inline-flex min-h-11 items-center underline hover:text-olive"
                        >
                          {item.label}
                        </a>
                      ))}
                    </li>
                  )}
                </ul>
              </details>
            )}
          </div>

          <p className="mt-5 pr-14 text-xs leading-5 text-ink/70">
            © {new Date().getFullYear()} <BrandWordmark />. {copyrightNote}
          </p>
        </div>

        {/* Desktop Layout */}
        <div className="hidden md:block">
          <Link href="/" aria-label={`${profile.businessName} home`} className="inline-flex min-h-11 items-center">
            <BrandLogo orientation="horizontal" size="lg" />
          </Link>
          <p className="mt-1 text-sm">{description}</p>
          <div className="mt-6 grid grid-cols-3 gap-x-10 gap-y-6 lg:grid-cols-4">
            {activeGroups.map((group) => (
              <DesktopColumn key={group.id} title={group.title} links={group.links} />
            ))}

            {showContactSection && (
              <div className="col-span-3 lg:col-span-1">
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
                  {whatsappHref && (
                    <li>
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1.5 underline hover:text-ink"
                      >
                        <WhatsappGlyph />
                        <span>Chat on WhatsApp</span>
                      </a>
                    </li>
                  )}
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
            © {new Date().getFullYear()} <BrandWordmark />. {copyrightNote}
          </p>
        </div>
      </div>
    </footer>
  );
}
