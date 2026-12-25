import { describe, expect, it } from "vitest";
import { adminSections, canAccessAdminSection, canAccessPermissions, DASHBOARD_PERMISSIONS, getPermittedAdminSections } from "./sections";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/auth/permissions";

describe("admin navigation & section RBAC filtering", () => {
  it("grants super_admin access to dashboard and all 12 sections", () => {
    const superAdmin = { roleSlug: "super_admin", permissions: [] as const };
    expect(canAccessPermissions(superAdmin, DASHBOARD_PERMISSIONS)).toBe(true);
    expect(getPermittedAdminSections(superAdmin).map((s) => s.slug)).toEqual(adminSections.map((s) => s.slug));
  });

  it("filters out settings and administrators for store_manager", () => {
    const manager = { roleSlug: "store_manager", permissions: DEFAULT_ROLE_PERMISSIONS.store_manager! };
    const slugs = getPermittedAdminSections(manager).map((s) => s.slug);
    expect(slugs).toContain("orders");
    expect(slugs).toContain("products");
    expect(slugs).toContain("media");
    expect(slugs).not.toContain("settings");
    expect(slugs).not.toContain("administrators");
  });

  it("restricts order_fulfillment to orders, inventory, and customers", () => {
    const fulfillment = { roleSlug: "order_fulfillment", permissions: DEFAULT_ROLE_PERMISSIONS.order_fulfillment! };
    const slugs = getPermittedAdminSections(fulfillment).map((s) => s.slug);
    expect(slugs).toEqual(["orders", "inventory", "customers"]);
    expect(canAccessPermissions(fulfillment, DASHBOARD_PERMISSIONS)).toBe(true);
  });

  it("denies all sections when an admin has no permissions", () => {
    const emptyAdmin = { roleSlug: "custom_empty", permissions: [] as const };
    expect(canAccessPermissions(emptyAdmin, DASHBOARD_PERMISSIONS)).toBe(false);
    expect(getPermittedAdminSections(emptyAdmin)).toEqual([]);
    const ordersSection = adminSections.find((s) => s.slug === "orders")!;
    expect(canAccessAdminSection(emptyAdmin, ordersSection)).toBe(false);
  });
});
