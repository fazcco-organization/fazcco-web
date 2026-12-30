import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STORE_PROFILE } from "@/features/settings/store-profile";
import { AuthenticationError, AuthorizationError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockAssertSameOrigin = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockGetAdminStoreProfile = vi.fn();
const mockUpdateStoreProfile = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => mockAssertSameOrigin(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/settings/service", () => ({
  getAdminStoreProfile: (...args: unknown[]) => mockGetAdminStoreProfile(...args),
  updateStoreProfile: (...args: unknown[]) => mockUpdateStoreProfile(...args),
}));

import { GET, PATCH } from "./route";

describe("/api/admin/settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertSameOrigin.mockReturnValue(undefined);
    mockEnforceRateLimit.mockResolvedValue(undefined);
  });

  it("GET returns 401 when unauthenticated", async () => {
    mockRequireAdminPermission.mockRejectedValue(new AuthenticationError("Admin authentication required."));
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("GET returns 403 when lacking settings:write", async () => {
    mockRequireAdminPermission.mockRejectedValue(new AuthorizationError("Missing required permission: settings:write"));
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("GET returns 200 with store profile for authorized admin", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1", name: "Owner" });
    mockGetAdminStoreProfile.mockResolvedValue({
      profile: DEFAULT_STORE_PROFILE,
      updatedAt: null,
      updatedByAdminName: null,
      isPersisted: false,
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.profile.supportEmail).toBe("info@fazcco.com");
  });

  it("PATCH rejects cross-origin CSRF requests with 403", async () => {
    mockAssertSameOrigin.mockImplementation(() => {
      throw new AuthorizationError("Cross-origin request rejected.");
    });
    const req = new Request("https://www.fazcco.com/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const res = await PATCH(req);
    expect(res.status).toBe(403);
  });

  it("PATCH rejects unauthorized admin with 403", async () => {
    mockRequireAdminPermission.mockRejectedValue(new AuthorizationError("Missing required permission: settings:write"));
    const req = new Request("https://www.fazcco.com/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const res = await PATCH(req);
    expect(res.status).toBe(403);
  });

  it("PATCH rejects invalid URLs and emails with 400", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1", name: "Owner" });
    const req = new Request("https://www.fazcco.com/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...DEFAULT_STORE_PROFILE,
        websiteUrl: "not-a-url",
        supportEmail: "bad-email",
      }),
    });

    const res = await PATCH(req);
    expect(res.status).toBe(400);
    expect(mockUpdateStoreProfile).not.toHaveBeenCalled();
  });

  it("PATCH saves valid store profile and returns 200", async () => {
    const admin = { id: 1, publicId: "ADM1", name: "Owner" };
    mockRequireAdminPermission.mockResolvedValue(admin);
    mockUpdateStoreProfile.mockResolvedValue({
      profile: {
        ...DEFAULT_STORE_PROFILE,
        supportHours: "Mon–Sat, 9:30 AM – 6:00 PM IST",
      },
      updatedAt: "2026-12-30T10:00:00.000Z",
      updatedByAdminName: "Owner",
      isPersisted: true,
    });

    const req = new Request("https://www.fazcco.com/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessName: "FAZCCO",
        tagline: "The Art of Everyday Skincare",
        websiteUrl: "https://www.fazcco.com",
        supportEmail: "info@fazcco.com",
        supportPhone: "+91 9645117229",
        businessAddress: "Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India",
        googleMapsUrl: "https://maps.app.goo.gl/y3npFe5oULpC1cbE8",
        whatsapp: null,
        supportHours: "Mon–Sat, 9:30 AM – 6:00 PM IST",
        socialLinks: { instagram: null, facebook: null, youtube: null },
        gstin: null,
      }),
    });

    const res = await PATCH(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.isPersisted).toBe(true);
    expect(json.profile.supportHours).toBe("Mon–Sat, 9:30 AM – 6:00 PM IST");
    expect(mockUpdateStoreProfile).toHaveBeenCalledTimes(1);
  });
});
