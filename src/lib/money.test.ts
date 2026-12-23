import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

describe("formatMoney (integer paise -> INR)", () => {
  it("formats whole rupee amounts without decimals", () => {
    expect(formatMoney(0)).toBe("₹0");
    expect(formatMoney(49900)).toBe("₹499");
    expect(formatMoney(125000)).toBe("₹1,250");
    expect(formatMoney(10000000)).toBe("₹1,00,000");
  });

  it("formats fractional rupee amounts cleanly", () => {
    expect(formatMoney(49950)).toBe("₹499.5");
    expect(formatMoney(19999)).toBe("₹199.99");
  });
});
