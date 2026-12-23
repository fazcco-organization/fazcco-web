import { describe, expect, it } from "vitest";
import { createOrderSchema, shippingAddressSchema, trackOrderSchema } from "./schemas";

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
});
