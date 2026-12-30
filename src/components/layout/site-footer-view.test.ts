import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_FOOTER_CONFIG } from "@/features/cms/site-config";
import { DEFAULT_STORE_PROFILE } from "@/features/settings/store-profile";
import SiteFooterView from "./site-footer-view";

describe("SiteFooterView", () => {
  it("renders mobile accordion groups, CMS links, WhatsApp CTA from StoreProfile, and desktop grid", () => {
    const html = renderToStaticMarkup(
      React.createElement(SiteFooterView, {
        profile: DEFAULT_STORE_PROFILE,
        description: DEFAULT_SITE_FOOTER_CONFIG.description,
        copyrightNote: DEFAULT_SITE_FOOTER_CONFIG.copyrightNote,
        showContactSection: true,
        showSocialLinks: true,
        activeGroups: DEFAULT_SITE_FOOTER_CONFIG.linkGroups,
      }),
    );

    // Brand and description
    expect(html).toContain("FAZCCO");
    expect(html).toContain(DEFAULT_SITE_FOOTER_CONFIG.description);

    // WhatsApp link uses official StoreProfile supportPhone (no hardcoded second number)
    expect(html).toContain("https://wa.me/919645117229");
    expect(html).toContain("Chat on WhatsApp");

    // Collapsible mobile <details> groups + desktop layout
    expect(html).toContain("<details");
    expect(html).toContain("Shop");
    expect(html).toContain("Company");
    expect(html).toContain("Customer Care");
    expect(html).toContain("md:hidden");
    expect(html).toContain("hidden md:block");

    // CMS links preserved
    expect(html).toContain('href="/products"');
    expect(html).toContain('href="/about"');
    expect(html).toContain('href="/privacy-policy"');
  });
});
