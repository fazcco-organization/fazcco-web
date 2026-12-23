import { describe, expect, it } from "vitest";
import { AuthorizationError } from "@/lib/errors";
import { assertAdminPermission, hasAdminPermission } from "./permissions";

describe("admin RBAC permissions", () => {
  it("grants super_admin all permissions", () => {
    const superAdmin = { roleSlug: "super_admin", permissions: [] as const };
    expect(hasAdminPermission(superAdmin, "admins:manage")).toBe(true);
    expect(() => assertAdminPermission(superAdmin, "settings:write")).not.toThrow();
  });

  it("enforces explicit permissions for non-super roles", () => {
    const fulfillment = { roleSlug: "order_fulfillment", permissions: ["orders:read", "orders:write"] as const };
    expect(hasAdminPermission(fulfillment, "orders:write")).toBe(true);
    expect(hasAdminPermission(fulfillment, "products:write")).toBe(false);
    expect(() => assertAdminPermission(fulfillment, "products:write")).toThrow(AuthorizationError);
  });
});
