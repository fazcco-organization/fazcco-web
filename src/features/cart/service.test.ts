import { describe, expect, it } from "vitest";
import { computeOrderTotals } from "./service";

describe("authoritative order total calculation (integer paise)", () => {
  it("calculates subtotal, discount, shipping, and total with inclusive tax (default)", () => {
    const totals = computeOrderTotals({
      lines: [
        { unitPricePaise: 44900, quantity: 2 },
        { unitPricePaise: 69900, quantity: 1 },
      ],
      discountPaise: 20000,
      shippingPaise: 6000,
    });
    expect(totals.subtotalPaise).toBe(159700);
    expect(totals.discountPaise).toBe(20000);
    expect(totals.shippingPaise).toBe(6000);
    expect(totals.taxPaise).toBe(0);
    expect(totals.totalPaise).toBe(145700);
  });

  it("supports configurable exclusive GST calculation when enabled", () => {
    const totals = computeOrderTotals({
      lines: [{ unitPricePaise: 100000, quantity: 1 }],
      discountPaise: 10000,
      shippingPaise: 5000,
      taxConfig: { mode: "exclusive", rateBps: 1800 }, // 18%
    });
    // Discounted subtotal = 90000; 18% = 16200; + 5000 shipping = 111200
    expect(totals.taxPaise).toBe(16200);
    expect(totals.totalPaise).toBe(111200);
  });

  it("caps discount so total never goes negative", () => {
    const totals = computeOrderTotals({
      lines: [{ unitPricePaise: 20000, quantity: 1 }],
      discountPaise: 99999,
      shippingPaise: 0,
    });
    expect(totals.discountPaise).toBe(20000);
    expect(totals.totalPaise).toBe(0);
  });
});
