import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_HOME_SECTIONS_CONFIG,
  DEFAULT_SITE_FOOTER_CONFIG,
  DEFAULT_SITE_NAVIGATION_CONFIG,
} from "@/features/cms/site-config";
import { AuthenticationError, AuthorizationError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockAssertSameOrigin = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockReadHome = vi.fn();
const mockUpdateHome = vi.fn();
const mockReadNav = vi.fn();
const mockUpdateNav = vi.fn();
const mockReadFooter = vi.fn();
const mockUpdateFooter = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => mockAssertSameOrigin(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/cms/site-config-service", () => ({
  readHomeSectionsUncached: (...args: unknown[]) => mockReadHome(...args),
  updateHomeSections: (...args: unknown[]) => mockUpdateHome(...args),
  readSiteNavigationUncached: (...args: unknown[]) => mockReadNav(...args),
  updateSiteNavigation: (...args: unknown[]) => mockUpdateNav(...args),
  readSiteFooterUncached: (...args: unknown[]) => mockReadFooter(...args),
  updateSiteFooter: (...args: unknown[]) => mockUpdateFooter(...args),
}));

import { GET as getHome, PATCH as patchHome } from "../home/route";
import { GET as getNav, PATCH as patchNav } from "../navigation/route";
import { GET as getFooter, PATCH as patchFooter } from "../footer/route";

describe("/api/admin/content/{home,navigation,footer}", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertSameOrigin.mockReturnValue(undefined);
    mockEnforceRateLimit.mockResolvedValue(undefined);
  });

  it("rejects unauthenticated and unauthorized requests", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Auth"));
    expect((await getHome()).status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Forbidden"));
    expect((await getNav()).status).toBe(403);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Forbidden"));
    expect((await getFooter()).status).toBe(403);
  });

  it("saves valid home, navigation, and footer updates (200)", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1" });

    mockUpdateHome.mockResolvedValue(DEFAULT_HOME_SECTIONS_CONFIG);
    const homeRes = await patchHome(
      new Request("https://www.fazcco.com/api/admin/content/home", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(DEFAULT_HOME_SECTIONS_CONFIG),
      }),
    );
    expect(homeRes.status).toBe(200);

    mockUpdateNav.mockResolvedValue(DEFAULT_SITE_NAVIGATION_CONFIG);
    const navRes = await patchNav(
      new Request("https://www.fazcco.com/api/admin/content/navigation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(DEFAULT_SITE_NAVIGATION_CONFIG),
      }),
    );
    expect(navRes.status).toBe(200);

    mockUpdateFooter.mockResolvedValue(DEFAULT_SITE_FOOTER_CONFIG);
    const footerRes = await patchFooter(
      new Request("https://www.fazcco.com/api/admin/content/footer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(DEFAULT_SITE_FOOTER_CONFIG),
      }),
    );
    expect(footerRes.status).toBe(200);
  });

  it("rejects invalid navigation URLs with 400", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1" });
    const badNav = {
      headerLinks: [
        ...DEFAULT_SITE_NAVIGATION_CONFIG.headerLinks,
        {
          id: "bad",
          label: "Bad",
          href: "javascript:alert(1)",
          enabled: true,
          sortOrder: 9,
          isExternal: false,
          isEssential: false,
        },
      ],
    };
    const res = await patchNav(
      new Request("https://www.fazcco.com/api/admin/content/navigation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(badNav),
      }),
    );
    expect(res.status).toBe(400);
  });
});
