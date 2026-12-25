import { describe, expect, it } from "vitest";
import {
  adminOrderListQuerySchema,
  createOrderSchema,
  shippingAddressSchema,
  trackOrderSchema,
  updateAdminOrderStatusSchema,
} from "./schemas";

describe("Zod validation schemas", () => {
  it("validates Indian shipping addresses and normalizes state & email", () => {
    const parsed = shippingAddressSchema.parse({
      fullName: "Asha Nair",
      phone: "9876543210",
      email: "Asha@Example.COM ",
      line1: "12 MG Road",
      city: "Kochi",
      district: "Ernakulam",
      stateCode: "kl",
      pincode: "682011",
    });
    expect(parsed.stateCode).toBe("KL");
    expect(parsed.email).toBe("asha@example.com");
  });

  it("rejects invalid Indian state codes and malformed PIN codes", () => {
    expect(
      shippingAddressSchema.safeParse({
        fullName: "Asha Nair",
        phone: "9876543210",
        email: "asha@example.com",
        line1: "12 MG Road",
        city: "Kochi",
        district: "Ernakulam",
        stateCode: "XX",
        pincode: "012345",
      }).success,
    ).toBe(false);
  });

  it("requires either trackingToken or orderNumber + email for guest tracking", () => {
    expect(trackOrderSchema.safeParse({ orderNumber: "FZC-20260101-ABCDEF" }).success).toBe(false);
    expect(trackOrderSchema.safeParse({ orderNumber: "FZC-20260101-ABCDEF", email: "a@b.com" }).success).toBe(true);
    expect(trackOrderSchema.safeParse({ trackingToken: "a_very_long_unpredictable_token_1234" }).success).toBe(true);
  });

  it("rejects zero or excessive line quantities on order creation", () => {
    const res = createOrderSchema.safeParse({
      shippingAddress: {
        fullName: "Asha Nair",
        phone: "9876543210",
        email: "asha@example.com",
        line1: "12 MG Road",
        city: "Kochi",
        district: "Ernakulam",
        stateCode: "KL",
        pincode: "682011",
      },
      items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 0 }],
    });
    expect(res.success).toBe(false);
  });

  it("validates admin order list query defaults, filters, and date range ordering", () => {
    const defaults = adminOrderListQuerySchema.parse({});
    expect(defaults).toEqual({
      status: "all",
      paymentStatus: "all",
      sort: "created_desc",
      page: 1,
      pageSize: 25,
    });

    const filtered = adminOrderListQuerySchema.parse({
      q: " FZC-2026 ",
      status: "confirmed",
      paymentStatus: "paid",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-25",
      sort: "total_desc",
      page: "2",
      pageSize: "50",
    });
    expect(filtered.q).toBe("FZC-2026");
    expect(filtered.page).toBe(2);
    expect(filtered.pageSize).toBe(50);

    expect(
      adminOrderListQuerySchema.safeParse({
        dateFrom: "2026-12-25",
        dateTo: "2026-12-01",
      }).success,
    ).toBe(false);

    expect(
      adminOrderListQuerySchema.safeParse({
        dateFrom: "12/25/2026",
      }).success,
    ).toBe(false);
  });

  it("validates admin order status transition payload and trims empty notes", () => {
    const parsed = updateAdminOrderStatusSchema.parse({
      toStatus: "confirmed",
      note: "   ",
    });
    expect(parsed).toEqual({ toStatus: "confirmed", note: undefined });

    const withNote = updateAdminOrderStatusSchema.parse({
      toStatus: "packed",
      note: " Packed and sealed ",
    });
    expect(withNote).toEqual({ toStatus: "packed", note: "Packed and sealed" });

    expect(updateAdminOrderStatusSchema.safeParse({ toStatus: "unknown" }).success).toBe(false);
  });
});
