import BagDrawer from "@/components/layout/bag-drawer";
import DevFixtureBanner from "@/components/layout/dev-fixture-banner";
import SiteFooter from "@/components/layout/site-footer";
import SiteHeader from "@/components/layout/site-header";
import { BagProvider } from "@/features/cart/bag-context";
import { getSiteNavigation } from "@/features/cms/site-config-service";
import { getStoreProfile } from "@/features/settings/service";

export default async function StorefrontLayout({ children }: { children: React.ReactNode }) {
  const [profile, navigation] = await Promise.all([getStoreProfile(), getSiteNavigation()]);
  const activeNavLinks = navigation.headerLinks.filter((l) => l.enabled);
  const sameAs = [
    profile.socialLinks.instagram,
    profile.socialLinks.facebook,
    profile.socialLinks.youtube,
  ].filter((url): url is string => Boolean(url));

  const organizationLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: profile.businessName,
    url: profile.websiteUrl,
    email: profile.supportEmail,
    telephone: profile.supportPhone,
    address: {
      "@type": "PostalAddress",
      streetAddress: profile.businessAddress,
      addressRegion: "Kerala",
      postalCode: "676301",
      addressCountry: "IN",
    },
    hasMap: profile.googleMapsUrl,
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };

  return (
    <BagProvider>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(organizationLd).replace(/</g, "\\u003c"),
        }}
      />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-paper focus:p-3">Skip to content</a>
      <DevFixtureBanner />
      <div className="relative">
        <SiteHeader links={activeNavLinks} />
        <main id="main">{children}</main>
        <SiteFooter />
      </div>
      <BagDrawer />
    </BagProvider>
  );
}
