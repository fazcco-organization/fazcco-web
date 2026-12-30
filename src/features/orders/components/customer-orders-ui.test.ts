import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OrderSummaryDto } from "../service";
import CustomerOrdersList from "./customer-orders-list";

const NOW = new Date("2026-12-25T10:00:00.000Z");

describe("CustomerOrdersList UI", () => {
  it("renders empty state when no orders exist", () => {
    const html = renderToStaticMarkup(React.createElement(CustomerOrdersList, { orders: [] }));
    expect(html).toContain("No orders yet");
    expect(html).toContain("Shop products");
  });

  it("renders product thumbnail, variant details, multi-item indicator, eye icon, and hides prominent order number", () => {
    const orders: OrderSummaryDto[] = [
      {
        publicId: "01ORD1",
        orderNumber: "FZC-20261225-000001",
        status: "shipped",
        paymentStatus: "paid",
        currency: "INR",
        subtotalPaise: 120000,
        discountPaise: 0,
        shippingPaise: 0,
        taxPaise: 0,
        totalPaise: 120000,
        couponCode: null,
        courierName: "Delhivery",
        trackingId: "DLV123",
        trackingUrl: null,
        estimatedDeliveryDate: null,
        reservationExpiresAt: null,
        createdAt: NOW,
        lineCount: 3,
        totalQuantity: 4,
        previewItem: {
          productSlug: "tulsi-wash",
          productName: "Tulsi Face Wash",
          variantLabel: "100 ml",
          quantity: 2,
          packStyle: "pump",
          tint: "#e5d6bb",
          image: {
            url: "https://res.cloudinary.com/demo/image/upload/tulsi.jpg",
            alt: "Tulsi Face Wash bottle",
            width: 800,
            height: 725,
          },
        },
      },
    ];

    const html = renderToStaticMarkup(React.createElement(CustomerOrdersList, { orders }));

    expect(html).toContain("Tulsi Face Wash");
    expect(html).toContain("100 ml");
    expect(html).toContain("Qty 2");
    expect(html).toContain("+2 more items");
    expect(html).toContain("res.cloudinary.com");
    expect(html).toContain('aria-label="View order details"');
    expect(html).toContain('title="View order details"');
    expect(html).toContain('href="/account/orders/FZC-20261225-000001"');
    // Order number is not displayed as prominent card heading text
    expect(html).not.toContain(">FZC-20261225-000001<");
    expect(html).not.toContain("View details");
  });

  it("renders ProductVisual SVG fallback when previewItem has no Cloudinary image", () => {
    const orders: OrderSummaryDto[] = [
      {
        publicId: "01ORD2",
        orderNumber: "FZC-20261225-000002",
        status: "confirmed",
        paymentStatus: "pending",
        currency: "INR",
        subtotalPaise: 59900,
        discountPaise: 0,
        shippingPaise: 0,
        taxPaise: 0,
        totalPaise: 59900,
        couponCode: null,
        courierName: null,
        trackingId: null,
        trackingUrl: null,
        estimatedDeliveryDate: null,
        reservationExpiresAt: null,
        createdAt: NOW,
        lineCount: 1,
        totalQuantity: 1,
        previewItem: {
          productSlug: "retinol-night-cream",
          productName: "Retinol Night Cream",
          variantLabel: "50 g",
          quantity: 1,
          packStyle: "jar",
          tint: "#e5d6bb",
          image: null,
        },
      },
    ];

    const html = renderToStaticMarkup(React.createElement(CustomerOrdersList, { orders }));
    expect(html).toContain("Retinol Night Cream");
    expect(html).toContain("packaging illustration");
  });
});
