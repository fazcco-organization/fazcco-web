import { describe, expect, it, vi } from "vitest";
import { sanitizeNextPath } from "@/features/auth/redirect-utils";
import { registerSchema } from "@/lib/validation/schemas";

const mockGetOptionalCustomer = vi.fn();
const mockListCustomerOrders = vi.fn();
const mockListCustomerAddresses = vi.fn();
const mockGetCustomerOrderByNumber = vi.fn();

vi.mock("@/lib/auth/customer-auth", () => ({
  getOptionalCustomer: () => mockGetOptionalCustomer(),
}));

vi.mock("@/features/orders/service", () => ({
  listCustomerOrders: (...args: unknown[]) => mockListCustomerOrders(...args),
  getCustomerOrderByNumber: (...args: unknown[]) => mockGetCustomerOrderByNumber(...args),
}));

vi.mock("@/features/customers/service", () => ({
  listCustomerAddresses: (...args: unknown[]) => mockListCustomerAddresses(...args),
}));

import AccountPage from "@/app/(storefront)/account/page";
import AccountAddressesPage from "@/app/(storefront)/account/addresses/page";
import AccountOrdersPage from "@/app/(storefront)/account/orders/page";
import AccountOrderDetailPage from "@/app/(storefront)/account/orders/[id]/page";

describe("customer account protection & validation", () => {
  it("sanitizes post-auth redirect paths against open redirects", () => {
    expect(sanitizeNextPath("/account/orders")).toBe("/account/orders");
    expect(sanitizeNextPath("/checkout")).toBe("/checkout");
    expect(sanitizeNextPath("https://evil.example")).toBe("/account");
    expect(sanitizeNextPath("//evil.example")).toBe("/account");
    expect(sanitizeNextPath(undefined)).toBe("/account");
  });

  it("validates confirmPassword in registerSchema when provided", () => {
    expect(
      registerSchema.safeParse({
        name: "Asha Nair",
        email: "asha@example.com",
        password: "Password123",
        confirmPassword: "Password123",
      }).success,
    ).toBe(true);

    expect(
      registerSchema.safeParse({
        name: "Asha Nair",
        email: "asha@example.com",
        password: "Password123",
        confirmPassword: "Mismatch123",
      }).success,
    ).toBe(false);
  });

  it("does not query customer orders or addresses on /account* pages when unauthenticated", async () => {
    mockGetOptionalCustomer.mockResolvedValue(null);

    await AccountPage();
    await AccountAddressesPage();
    await AccountOrdersPage();
    await AccountOrderDetailPage({ params: Promise.resolve({ id: "FZC-1" }) });

    expect(mockListCustomerOrders).not.toHaveBeenCalled();
    expect(mockListCustomerAddresses).not.toHaveBeenCalled();
    expect(mockGetCustomerOrderByNumber).not.toHaveBeenCalled();
  });

  it("queries only the authenticated customer's own records on /account* pages", async () => {
    mockGetOptionalCustomer.mockResolvedValue({
      id: 77,
      publicId: "01CUST77",
      email: "me@example.com",
      name: "Meera",
      phone: null,
      emailVerifiedAt: null,
    });
    mockListCustomerOrders.mockResolvedValue([]);
    mockListCustomerAddresses.mockResolvedValue([]);

    await AccountPage();
    expect(mockListCustomerOrders).toHaveBeenCalledWith(77);
    expect(mockListCustomerAddresses).toHaveBeenCalledWith(77);
  });
});
