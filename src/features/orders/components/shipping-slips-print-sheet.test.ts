import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminShippingSlipDto } from "../admin-service";
import { chunkShippingSlips, ShippingSlipsDocument } from "./shipping-slips-print-sheet";

const NOW = new Date("2026-12-25T10:00:00.000Z");

function makeSlip(index: number, overrides: Partial<AdminShippingSlipDto> = {}): AdminShippingSlipDto {
  return {
    orderNumber: `FZC-20261225-00000${index}`,
    createdAt: NOW,
    status: "confirmed",
    paymentStatus: "pending",
    paymentMethod: "cod",
    codAmountPaise: 129900,
    totalPaise: 129900,
    customerNotes: null,
    shippingAddress: {
      fullName: `Customer ${index}`,
      phone: "9876543210",
      line1: "12 MG Road, Building A, Near Central Park",
      line2: "Floor 3, Opposite Metro Station",
      city: "Kochi",
      district: "Ernakulam",
      stateCode: "KL",
      stateName: "Kerala",
      pincode: "682011",
      country: "India",
    },
    items: [
      {
        productName: "Retinol Night Cream",
        variantLabel: "50 g",
        quantity: 1,
      },
    ],
    ...overrides,
  };
}

describe("ShippingSlipsDocument & pagination", () => {
  it("chunks slips into exactly 6 slips per A4 page (1, 6, and 7 slips)", () => {
    expect(chunkShippingSlips([1], 6)).toHaveLength(1);
    expect(chunkShippingSlips([1, 2, 3, 4, 5, 6], 6)).toHaveLength(1);
    const seven = chunkShippingSlips([1, 2, 3, 4, 5, 6, 7], 6);
    expect(seven).toHaveLength(2);
    expect(seven[0]).toHaveLength(6);
    expect(seven[1]).toHaveLength(1);

    const sevenHtml = renderToStaticMarkup(
      React.createElement(ShippingSlipsDocument, {
        slips: [1, 2, 3, 4, 5, 6, 7].map((i) => makeSlip(i)),
      }),
    );
    const pageMatches = sevenHtml.match(/class="shipping-slip-page"/g);
    expect(pageMatches).toHaveLength(2);
    const cardMatches = sevenHtml.match(/shipping-slip-card/g);
    expect(cardMatches).toHaveLength(7);
  });

  it("renders full historical long address, long customer name, long product names, and compact/extreme fallback without truncation", () => {
    const longLine1 = "Plot 44, Residency Enclave, Phase 2, Behind Heritage Square, Near Old Municipal Library";
    const longLine2 = "Apartment 14B, Tower C, Opposite District Collectorate Main Gate";
    const longName = "Thiruvananthapuram Padmanabhan Subramanian";
    const longProduct = "FAZCCO Brightening Botanical Vitamin C & Niacinamide Barrier Repair Serum";

    const slips = [
      makeSlip(1, {
        paymentMethod: "cod",
        paymentStatus: "pending",
        codAmountPaise: 129900,
        totalPaise: 129900,
        customerNotes: "Call before delivery and leave with security guard if unavailable at reception desk.",
        shippingAddress: {
          fullName: longName,
          phone: "9123456789",
          line1: longLine1,
          line2: longLine2,
          city: "Thiruvananthapuram",
          district: "Thiruvananthapuram",
          stateCode: "KL",
          stateName: "Kerala",
          pincode: "695001",
          country: "India",
        },
        items: [
          { productName: longProduct, variantLabel: "30 ml", quantity: 1 },
          { productName: "Tulsi Gentle Cleanser", variantLabel: "100 ml", quantity: 2 },
          { productName: "Beetroot Lip Balm", variantLabel: "15 g", quantity: 1 },
        ],
      }),
      makeSlip(2, {
        paymentMethod: "prepaid",
        paymentStatus: "paid",
        codAmountPaise: 0,
        totalPaise: 89900,
      }),
    ];

    const html = renderToStaticMarkup(React.createElement(ShippingSlipsDocument, { slips }));

    expect(html).toContain('id="shipping-slips-print-root"');
    expect(html).toContain("hidden print:block");
    expect(html).toContain('data-slip-density="extreme"');
    expect(html).toContain(longName);
    expect(html).toContain(longLine1);
    expect(html).toContain(longLine2);
    expect(html).toContain("695001");
    expect(html).toContain("FAZCCO Brightening Botanical Vitamin C &amp; Niacinamide Barrier Repair Serum");
    expect(html).toContain("[overflow-wrap:anywhere]");
    expect(html).toContain("+2 more items — see order FZC-20261225-000001");
    expect(html).toContain("Delivery note on file — see order FZC-20261225-000001");
    expect(html).toContain("Collect COD:");
    expect(html).toContain("Order Total:");
  });
});
