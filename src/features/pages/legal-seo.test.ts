import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_NAVIGATION_CONFIG } from "@/features/cms/site-config";
import { DEFAULT_STORE_PROFILE } from "@/features/settings/store-profile";

const mockGetPublishedCmsPageBySlug = vi.fn();
const mockGetStoreProfile = vi.fn();
const mockGetSiteNavigation = vi.fn();

vi.mock("@/features/cms/service", () => ({
  getPublishedCmsPageBySlug: (...args: unknown[]) => mockGetPublishedCmsPageBySlug(...args),
}));

vi.mock("@/features/settings/service", () => ({
  getStoreProfile: (...args: unknown[]) => mockGetStoreProfile(...args),
}));

vi.mock("@/features/cms/site-config-service", () => ({
  getSiteNavigation: (...args: unknown[]) => mockGetSiteNavigation(...args),
}));

vi.mock("@/components/layout/bag-drawer", () => ({ default: () => null }));
vi.mock("@/components/layout/dev-fixture-banner", () => ({ default: () => null }));
vi.mock("@/components/layout/site-footer", () => ({ default: () => null }));
vi.mock("@/components/layout/site-header", () => ({ default: () => null }));
vi.mock("@/features/cart/bag-context", () => ({
  BagProvider: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
}));

import { legalMetadata } from "./legal-page";
import StorefrontLayout from "@/app/(storefront)/layout";

describe("legalMetadata indexing rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns robots noindex, follow when legal page is unpublished or unavailable", async () => {
    mockGetPublishedCmsPageBySlug.mockResolvedValueOnce({ status: "not_published" });
    const draftMeta = await legalMetadata("privacy-policy");
    expect(draftMeta.robots).toEqual({ index: false, follow: true });
    expect(draftMeta.alternates).toEqual({ canonical: "/privacy-policy" });

    mockGetPublishedCmsPageBySlug.mockResolvedValueOnce({ status: "unavailable" });
    const unavailableMeta = await legalMetadata("terms");
    expect(unavailableMeta.robots).toEqual({ index: false, follow: true });
    expect(unavailableMeta.alternates).toEqual({ canonical: "/terms" });
  });

  it("preserves normal indexing and SEO metadata when legal page is published", async () => {
    mockGetPublishedCmsPageBySlug.mockResolvedValueOnce({
      status: "ok",
      page: {
        slug: "privacy-policy",
        title: "Privacy policy",
        seoTitle: "FAZCCO Privacy Policy",
        seoDescription: "How FAZCCO handles customer data.",
        intro: null,
      },
    });

    const pubMeta = await legalMetadata("privacy-policy");
    expect(pubMeta.title).toBe("FAZCCO Privacy Policy");
    expect(pubMeta.description).toBe("How FAZCCO handles customer data.");
    expect(pubMeta.alternates).toEqual({ canonical: "/privacy-policy" });
    expect(pubMeta.robots).toBeUndefined();
  });
});

describe("StorefrontLayout Organization JSON-LD escaping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSiteNavigation.mockResolvedValue(DEFAULT_SITE_NAVIGATION_CONFIG);
  });

  it("escapes < as \\u003c in serialized Organization JSON-LD while preserving valid JSON", async () => {
    mockGetStoreProfile.mockResolvedValueOnce({
      ...DEFAULT_STORE_PROFILE,
      businessName: "FAZCCO </script><script>alert(1)</script>",
    });

    const el = await StorefrontLayout({
      children: React.createElement("div", null, "content"),
    });
    const html = renderToStaticMarkup(el);

    expect(html).not.toContain("</script><script>");
    expect(html).toContain("\\u003c/script>\\u003cscript>alert(1)\\u003c/script>");

    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!);
    expect(parsed["@type"]).toBe("Organization");
    expect(parsed.name).toBe("FAZCCO </script><script>alert(1)</script>");
    expect(parsed.url).toBe("https://www.fazcco.com");
    expect(parsed.email).toBe("info@fazcco.com");
  });
});
