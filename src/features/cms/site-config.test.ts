import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_HOME_SECTIONS_CONFIG,
  DEFAULT_SITE_FOOTER_CONFIG,
  DEFAULT_SITE_NAVIGATION_CONFIG,
  FOOTER_CMS_CACHE_TAG,
  HOME_CMS_CACHE_TAG,
  homeSectionsConfigSchema,
  isSafeHref,
  NAVIGATION_CMS_CACHE_TAG,
  parseHomeSectionsJson,
  parseSiteFooterJson,
  parseSiteNavigationJson,
  siteFooterConfigSchema,
  siteNavigationConfigSchema,
} from "./site-config";

const mockRevalidateTag = vi.fn();
const mockRevalidatePath = vi.fn();
const mockIsDatabaseConfigured = vi.fn();
const mockGetDb = vi.fn();

vi.mock("next/cache", () => ({
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
  unstable_cache: (fn: () => unknown) => fn,
}));

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => mockIsDatabaseConfigured(),
  getDb: () => mockGetDb(),
  classifyDbError: () => "unavailable",
}));

import {
  invalidateSiteCmsCache,
  readHomeSectionsUncached,
  readSiteFooterUncached,
  readSiteNavigationUncached,
} from "./site-config-service";

describe("site-config validation and defaults", () => {
  it("validates safe URLs and blocks javascript:/data:/protocol-relative URLs", () => {
    expect(isSafeHref("/products")).toBe(true);
    expect(isSafeHref("/#routine")).toBe(true);
    expect(isSafeHref("https://www.fazcco.com")).toBe(true);
    expect(isSafeHref("javascript:alert(1)")).toBe(false);
    expect(isSafeHref("data:text/html,hi")).toBe(false);
    expect(isSafeHref("//evil.example.com")).toBe(false);
  });

  it("validates default homepage, navigation, and footer configs", () => {
    expect(homeSectionsConfigSchema.safeParse(DEFAULT_HOME_SECTIONS_CONFIG).success).toBe(true);
    expect(siteNavigationConfigSchema.safeParse(DEFAULT_SITE_NAVIGATION_CONFIG).success).toBe(true);
    expect(siteFooterConfigSchema.safeParse(DEFAULT_SITE_FOOTER_CONFIG).success).toBe(true);
  });

  it("sorts homepage sections and navigation links by sortOrder", () => {
    const reversed = {
      sections: DEFAULT_HOME_SECTIONS_CONFIG.sections.map((s, idx) => ({
        ...s,
        sortOrder: 8 - idx,
      })),
    };
    const parsedHome = parseHomeSectionsJson(JSON.stringify(reversed));
    expect(parsedHome.sections[0]!.id).toBe("philosophy");
    expect(parsedHome.sections[7]!.id).toBe("hero");

    const reversedNav = {
      headerLinks: DEFAULT_SITE_NAVIGATION_CONFIG.headerLinks.map((l, idx) => ({
        ...l,
        sortOrder: 10 - idx,
      })),
    };
    const parsedNav = parseSiteNavigationJson(JSON.stringify(reversedNav));
    expect(parsedNav.headerLinks[0]!.label).toBe("Recommended");
  });

  it("rejects duplicate navigation entries or removing essential /products link", () => {
    const dup = siteNavigationConfigSchema.safeParse({
      headerLinks: [
        ...DEFAULT_SITE_NAVIGATION_CONFIG.headerLinks,
        {
          id: "dup",
          label: "Catalog",
          href: "/products",
          enabled: true,
          sortOrder: 9,
          isExternal: false,
          isEssential: false,
        },
      ],
    });
    expect(dup.success).toBe(false);

    const missingCatalog = siteNavigationConfigSchema.safeParse({
      headerLinks: DEFAULT_SITE_NAVIGATION_CONFIG.headerLinks.map((l) =>
        l.href === "/products" ? { ...l, enabled: false } : l,
      ),
    });
    expect(missingCatalog.success).toBe(false);
  });

  it("falls back to safe defaults on malformed JSON", () => {
    expect(parseHomeSectionsJson("bad-json")).toEqual(DEFAULT_HOME_SECTIONS_CONFIG);
    expect(parseSiteNavigationJson(null)).toEqual(DEFAULT_SITE_NAVIGATION_CONFIG);
    expect(parseSiteFooterJson("{broken")).toEqual(DEFAULT_SITE_FOOTER_CONFIG);
  });
});

describe("site-config-service DB fallback and cache invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns defaults when DB is unconfigured or throws", async () => {
    mockIsDatabaseConfigured.mockReturnValue(false);
    expect(await readHomeSectionsUncached()).toEqual(DEFAULT_HOME_SECTIONS_CONFIG);
    expect(await readSiteNavigationUncached()).toEqual(DEFAULT_SITE_NAVIGATION_CONFIG);
    expect(await readSiteFooterUncached()).toEqual(DEFAULT_SITE_FOOTER_CONFIG);

    mockIsDatabaseConfigured.mockReturnValue(true);
    mockGetDb.mockImplementation(() => {
      throw new Error("DB down");
    });
    expect(await readHomeSectionsUncached()).toEqual(DEFAULT_HOME_SECTIONS_CONFIG);
  });

  it("invalidates cache tags and paths", () => {
    invalidateSiteCmsCache(HOME_CMS_CACHE_TAG, ["/"]);
    expect(mockRevalidateTag).toHaveBeenCalledWith(HOME_CMS_CACHE_TAG, { expire: 0 });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/", "layout");

    invalidateSiteCmsCache(NAVIGATION_CMS_CACHE_TAG, ["/"]);
    expect(mockRevalidateTag).toHaveBeenCalledWith(NAVIGATION_CMS_CACHE_TAG, { expire: 0 });

    invalidateSiteCmsCache(FOOTER_CMS_CACHE_TAG, ["/"]);
    expect(mockRevalidateTag).toHaveBeenCalledWith(FOOTER_CMS_CACHE_TAG, { expire: 0 });
  });
});
