import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/auth/permissions";

const mockRedirect = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockNotFound = vi.fn((): never => {
  throw new Error("NEXT_NOT_FOUND");
});

const mockGetCurrentAdmin = vi.fn();
const mockRequireAdmin = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
  notFound: () => mockNotFound(),
}));

vi.mock("@/lib/auth/admin-auth", () => ({
  getCurrentAdmin: (...args: unknown[]) => mockGetCurrentAdmin(...args),
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => true,
}));

vi.mock("@/features/admin/admin-shell", () => ({
  default: ({ admin, children }: { admin: { email: string }; children: unknown }) => ({ type: "AdminShell", admin, children }),
}));

vi.mock("@/features/admin/admin-unauthorized", () => ({
  default: () => ({ type: "AdminUnauthorized" }),
}));

import ProtectedAdminLayout from "./layout";
import AdminDashboardPage from "./page";
import AdminSectionPage from "./[section]/page";
import AdminLoginPage from "../login/page";

describe("admin route protection & RBAC enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated visitors to /admin/login even if ADMIN_SHELL_PREVIEW=true", async () => {
    const prevPreview = process.env.ADMIN_SHELL_PREVIEW;
    process.env.ADMIN_SHELL_PREVIEW = "true";
    mockGetCurrentAdmin.mockResolvedValue(null);

    try {
      await expect(ProtectedAdminLayout({ children: "secret" })).rejects.toThrow("NEXT_REDIRECT:/admin/login");
      expect(mockRedirect).toHaveBeenCalledWith("/admin/login");
    } finally {
      process.env.ADMIN_SHELL_PREVIEW = prevPreview;
    }
  });

  it("renders AdminShell when authenticated", async () => {
    mockGetCurrentAdmin.mockResolvedValue({
      id: 1,
      publicId: "01ADMIN",
      email: "admin@fazcco.com",
      name: "Admin",
      roleId: 1,
      roleSlug: "super_admin",
      permissions: DEFAULT_ROLE_PERMISSIONS.super_admin!,
    });

    const result = (await ProtectedAdminLayout({ children: "ok" })) as unknown as {
      type: () => unknown;
      props: { admin: { email: string; id?: number }; children: unknown };
    };
    expect(typeof result.type).toBe("function");
    expect(result.props.admin.email).toBe("admin@fazcco.com");
    expect(result.props.admin.id).toBeUndefined();
    expect(result.props.children).toBe("ok");
  });

  it("redirects already-authenticated admins away from /admin/login to /admin", async () => {
    mockGetCurrentAdmin.mockResolvedValue({
      id: 1,
      publicId: "01ADMIN",
      email: "admin@fazcco.com",
      name: "Admin",
      roleId: 1,
      roleSlug: "super_admin",
      permissions: DEFAULT_ROLE_PERMISSIONS.super_admin!,
    });

    await expect(AdminLoginPage()).rejects.toThrow("NEXT_REDIRECT:/admin");
  });

  it("blocks authenticated admins missing section permissions with AdminUnauthorized", async () => {
    mockRequireAdmin.mockResolvedValue({
      id: 2,
      publicId: "01OPS",
      email: "ops@fazcco.com",
      name: "Ops",
      roleId: 3,
      roleSlug: "order_fulfillment",
      permissions: DEFAULT_ROLE_PERMISSIONS.order_fulfillment!,
    });

    const settingsRes = (await AdminSectionPage({ params: Promise.resolve({ section: "settings" }) })) as { type: () => { type: string } };
    expect(settingsRes.type().type).toBe("AdminUnauthorized");
  });

  it("blocks dashboard when admin lacks dashboard:read", async () => {
    mockRequireAdmin.mockResolvedValue({
      id: 3,
      publicId: "01CUSTOM",
      email: "custom@fazcco.com",
      name: "Custom",
      roleId: 4,
      roleSlug: "custom",
      permissions: [],
    });

    const dashRes = (await AdminDashboardPage()) as { type: () => { type: string } };
    expect(dashRes.type().type).toBe("AdminUnauthorized");
  });
});
