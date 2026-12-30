import type { Metadata, Viewport } from "next";
import { Bodoni_Moda, Cinzel, Manrope, Playfair_Display } from "next/font/google";
import ScrollToTop from "@/components/shared/scroll-to-top";
import { siteConfig } from "@/config/site";
import { EDITORIAL_IMAGES } from "@/lib/editorial-images";
import "./globals.css";

const sans = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-manrope", display: "swap" });
const display = Playfair_Display({ subsets: ["latin"], weight: ["400", "500", "600"], style: ["normal", "italic"], variable: "--font-playfair", display: "swap" });
const editorial = Bodoni_Moda({ subsets: ["latin"], weight: ["400"], variable: "--font-bodoni", display: "swap" });
const brand = Cinzel({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-cinzel", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: { default: `${siteConfig.name} — ${siteConfig.tagline}`, template: `%s | ${siteConfig.name}` },
  description: siteConfig.description,
  openGraph: { type: "website", siteName: siteConfig.name, images: [{ url: EDITORIAL_IMAGES["hero-campaign"] }] },
  icons: { icon: "/favicon.png" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f8f4eb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${editorial.variable} ${brand.variable}`}>
      <body className="font-sans antialiased">
        {children}
        <ScrollToTop />
      </body>
    </html>
  );
}
