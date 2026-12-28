import { describe, expect, it } from "vitest";
import { getDistrictsForState, INDIA_DISTRICTS_BY_STATE, isDistrictInState } from "./india-districts";
import { INDIA_STATES } from "./india-states";
import { customerAddressSchema, shippingAddressSchema } from "@/lib/validation/schemas";

describe("INDIA_DISTRICTS_BY_STATE", () => {
  it("covers all 36 states and union territories in INDIA_STATES with non-empty district lists", () => {
    expect(INDIA_STATES).toHaveLength(36);
    for (const [code] of INDIA_STATES) {
      const districts = INDIA_DISTRICTS_BY_STATE[code];
      expect(Array.isArray(districts)).toBe(true);
      expect(districts.length).toBeGreaterThan(0);
    }
    expect(Object.keys(INDIA_DISTRICTS_BY_STATE)).toHaveLength(INDIA_STATES.length);
  });

  it("includes expected key districts (KL -> Ernakulam, WB -> Kolkata, KA -> Bengaluru Urban)", () => {
    expect(getDistrictsForState("KL")).toContain("Ernakulam");
    expect(getDistrictsForState("kl")).toContain("Ernakulam");
    expect(getDistrictsForState("WB")).toContain("Kolkata");
    expect(getDistrictsForState("KA")).toContain("Bengaluru Urban");
    expect(getDistrictsForState("XX")).toEqual([]);
  });

  it("validates district membership per state", () => {
    expect(isDistrictInState("KL", "Ernakulam")).toBe(true);
    expect(isDistrictInState("KL", "Kolkata")).toBe(false);
    expect(isDistrictInState("WB", "Ernakulam")).toBe(false);
    expect(isDistrictInState("XX", "Ernakulam")).toBe(false);
  });
});

describe("Address state-district Zod validation", () => {
  const baseShipping = {
    fullName: "Asha Nair",
    phone: "9876543210",
    email: "asha@example.com",
    line1: "12 MG Road",
    city: "Kochi",
    pincode: "682011",
  };

  it("accepts valid Kerala -> Ernakulam and West Bengal -> Kolkata combinations", () => {
    expect(
      shippingAddressSchema.safeParse({
        ...baseShipping,
        stateCode: "KL",
        district: "Ernakulam",
      }).success,
    ).toBe(true);

    expect(
      customerAddressSchema.safeParse({
        fullName: "Riya Sen",
        phone: "9876543210",
        line1: "45 Park Street",
        city: "Kolkata",
        stateCode: "WB",
        district: "Kolkata",
        pincode: "700016",
      }).success,
    ).toBe(true);
  });

  it("rejects districts belonging to another state", () => {
    const res = shippingAddressSchema.safeParse({
      ...baseShipping,
      stateCode: "KL",
      district: "Kolkata",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0]?.path).toEqual(["district"]);
    }

    expect(
      customerAddressSchema.safeParse({
        fullName: "Asha Nair",
        phone: "9876543210",
        line1: "12 MG Road",
        city: "Bengaluru",
        stateCode: "KA",
        district: "Ernakulam",
        pincode: "560001",
      }).success,
    ).toBe(false);
  });
});
