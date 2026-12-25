import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, RateLimitError } from "@/lib/errors";

const mockLoginAdmin = vi.fn();
const mockGetAdminFromSessionToken = vi.fn();
const mockRequireAdmin = vi.fn();
const mockRevokeAdminSession = vi.fn();
const mockSetAdminSessionCookie = vi.fn();
const mockGetAdminSessionCookie = vi.fn();
const mockClearAdminSessionCookie = vi.fn();
const mockRecordAdminAuditLog = vi.fn();
const mockIsDatabaseConfigured = vi.fn(() => true);

vi.mock("@/lib/auth/admin-auth", () => ({
  loginAdmin: (...args: unknown[]) => mockLoginAdmin(...args),
  getAdminFromSessionToken: (...args: unknown[]) => mockGetAdminFromSessionToken(...args),
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
  revokeAdminSession: (...args: unknown[]) => mockRevokeAdminSession(...args),
}));

vi.mock("@/lib/auth/cookies", () => ({
  setAdminSessionCookie: (...args: unknown[]) => mockSetAdminSessionCookie(...args),
  getAdminSessionCookie: (...args: unknown[]) => mockGetAdminSessionCookie(...args),
  clearAdminSessionCookie: (...args: unknown[]) => mockClearAdminSessionCookie(...args),
  getGuestCartCookie: vi.fn(),
  setGuestCartCookie: vi.fn(),
}));

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: (...args: unknown[]) => mockRecordAdminAuditLog(...args),
}));

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => mockIsDatabaseConfigured(),
  classifyDbError: () => "error",
}));

import { POST as loginPost } from "./login/route";
import { POST as logoutPost } from "./logout/route";
import { GET as meGet } from "./me/route";

const SAMPLE_ADMIN = {
  id: 1,
  publicId: "01ADMINPUBLICID",
  email: "owner@fazcco.com",
  name: "Super Owner",
  roleId: 1,
  roleSlug: "super_admin",
  permissions: ["dashboard:read", "orders:read"] as const,
};

function makeJsonReq(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://fazcco.com",
      host: "fazcco.com",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("admin auth API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsDatabaseConfigured.mockReturnValue(true);
  });

  it("POST /api/admin/auth/login succeeds, sets HttpOnly cookie, and omits sensitive fields", async () => {
    const expiresAt = new Date(Date.now() + 3600_000);
    mockLoginAdmin.mockResolvedValue({
      admin: { ...SAMPLE_ADMIN, passwordHash: "scrypt$should-never-leak" },
      session: { rawToken: "secret-raw-token-xyz", expiresAt },
    });

    const res = await loginPost(makeJsonReq("https://fazcco.com/api/admin/auth/login", { email: "owner@fazcco.com", password: "StrongPassword#1" }));
    expect(res.status).toBe(200);
    expect(mockSetAdminSessionCookie).toHaveBeenCalledWith("secret-raw-token-xyz", expiresAt);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "admin.login", adminPublicId: "01ADMINPUBLICID" }));

    const json = await res.json();
    expect(json.admin).toEqual({
      publicId: "01ADMINPUBLICID",
      email: "owner@fazcco.com",
      name: "Super Owner",
      roleSlug: "super_admin",
      permissions: ["dashboard:read", "orders:read"],
    });
    expect(JSON.stringify(json)).not.toContain("secret-raw-token-xyz");
    expect(JSON.stringify(json)).not.toContain("passwordHash");
    expect(JSON.stringify(json)).not.toContain("scrypt$");
  });

  it("POST /api/admin/auth/login returns generic 401 on invalid credentials or inactive account", async () => {
    mockLoginAdmin.mockRejectedValue(new AuthenticationError("Invalid email or password."));

    const res = await loginPost(makeJsonReq("https://fazcco.com/api/admin/auth/login", { email: "owner@fazcco.com", password: "wrong" }));
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toEqual({ code: "UNAUTHENTICATED", message: "Invalid email or password." });
    expect(mockSetAdminSessionCookie).not.toHaveBeenCalled();
  });

  it("POST /api/admin/auth/login enforces rate limits with 429 and Retry-After", async () => {
    mockLoginAdmin.mockRejectedValue(new RateLimitError(120));

    const res = await loginPost(makeJsonReq("https://fazcco.com/api/admin/auth/login", { email: "owner@fazcco.com", password: "wrong" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("120");
  });

  it("POST /api/admin/auth/login rejects cross-site CSRF requests with 403", async () => {
    const res = await loginPost(
      makeJsonReq("https://fazcco.com/api/admin/auth/login", { email: "owner@fazcco.com", password: "StrongPassword#1" }, { origin: "https://evil.example" }),
    );
    expect(res.status).toBe(403);
    expect(mockLoginAdmin).not.toHaveBeenCalled();
  });

  it("POST /api/admin/auth/logout revokes DB session, clears cookie, and records audit", async () => {
    mockGetAdminSessionCookie.mockResolvedValue("valid-token");
    mockGetAdminFromSessionToken.mockResolvedValue(SAMPLE_ADMIN);

    const res = await logoutPost(makeJsonReq("https://fazcco.com/api/admin/auth/logout", {}));
    expect(res.status).toBe(200);
    expect(mockRevokeAdminSession).toHaveBeenCalledWith("valid-token");
    expect(mockClearAdminSessionCookie).toHaveBeenCalledTimes(1);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "admin.logout" }));
  });

  it("POST /api/admin/auth/logout handles expired or missing sessions safely (clears cookie, returns 401)", async () => {
    mockGetAdminSessionCookie.mockResolvedValue("expired-token");
    mockGetAdminFromSessionToken.mockResolvedValue(null);

    const res = await logoutPost(makeJsonReq("https://fazcco.com/api/admin/auth/logout", {}));
    expect(res.status).toBe(401);
    expect(mockRevokeAdminSession).toHaveBeenCalledWith("expired-token");
    expect(mockClearAdminSessionCookie).toHaveBeenCalledTimes(1);
  });

  it("GET /api/admin/auth/me returns 401 when unauthenticated and safe profile when authenticated", async () => {
    mockRequireAdmin.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauth = await meGet();
    expect(unauth.status).toBe(401);

    mockRequireAdmin.mockResolvedValueOnce(SAMPLE_ADMIN);
    const auth = await meGet();
    expect(auth.status).toBe(200);
    const json = await auth.json();
    expect(json.admin.email).toBe("owner@fazcco.com");
    expect(json.admin.id).toBeUndefined();
  });
});
