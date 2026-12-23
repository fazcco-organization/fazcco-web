import BagDrawer from "@/components/layout/bag-drawer";
import DevFixtureBanner from "@/components/layout/dev-fixture-banner";
import SiteFooter from "@/components/layout/site-footer";
import SiteHeader from "@/components/layout/site-header";
import { BagProvider } from "@/features/cart/bag-context";

export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    <BagProvider>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-paper focus:p-3">Skip to content</a>
      <DevFixtureBanner />
      <div className="relative">
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </div>
      <BagDrawer />
    </BagProvider>
  );
}
