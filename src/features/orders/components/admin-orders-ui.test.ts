import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminOrderDetailDto, AdminOrderListResult } from "../admin-service";
import {
  buildOrderDetailHref,
  buildOrderListApiParams,
  buildOrderListSearchParams,
  DEFAULT_ORDER_LIST_FILTERS,
  parseOrderListFiltersFromSearchParams,
  sanitizeOrdersReturnQuery,
} from "../order-list-url";
import AdminOrderDetail, { getOrderStatusTransitionDescription } from "./admin-order-detail";
import AdminOrdersManager from "./admin-orders-manager";

const NOW = new Date("2026-12-25T10:00:00.000Z");

const EMPTY_LIST: AdminOrderListResult = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 25,
  totalPages: 1,
};

const POPULATED_LIST: AdminOrderListResult = {
  items: [
    {
      publicId: "01ORD1",
      orderNumber: "FZC-20261225-000001",
      status: "pending_payment",
      paymentStatus: "paid",
      currency: "INR",
      subtotalPaise: 120000,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 120000,
      couponCode: null,
      customerType: "registered",
      customerName: "Asha Nair",
      customerEmail: "asha@example.com",
      reservationExpiresAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      lineCount: 2,
      totalQuantity: 3,
      allowedNextStatuses: ["confirmed", "cancelled"],
      previewItem: {
        productSlug: "tulsi-wash",
        productName: "Tulsi Face Wash",
        variantLabel: "100 ml",
        quantity: 2,
        packStyle: "pump",
        tint: "#e5d6bb",
        image: null,
      },
    },
    {
      publicId: "01ORD2",
      orderNumber: "FZC-20261225-000002",
      status: "confirmed",
      paymentStatus: "paid",
      currency: "INR",
      subtotalPaise: 85000,
      discountPaise: 5000,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 80000,
      couponCode: "SAVE50",
      customerType: "guest",
      customerName: "Meera Rao",
      customerEmail: "meera@example.com",
      reservationExpiresAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ],
  total: 52,
  page: 2,
  pageSize: 25,
  totalPages: 3,
};

function makeOrderDetail(overrides: Partial<AdminOrderDetailDto> = {}): AdminOrderDetailDto {
  return {
    publicId: "01ORD1",
    orderNumber: "FZC-20261225-000001",
    status: "pending_payment",
    paymentStatus: "paid",
    currency: "INR",
    subtotalPaise: 120000,
    discountPaise: 10000,
    shippingPaise: 5000,
    taxPaise: 0,
    totalPaise: 115000,
    couponCode: "WELCOME10",
    customerType: "registered",
    customerName: "Asha Nair",
    customerEmail: "asha@example.com",
    customerNotes: "Leave at reception",
    courierName: null,
    trackingId: null,
    trackingUrl: null,
    estimatedDeliveryDate: null,
    reservationExpiresAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    items: [
      {
        productSlug: "tulsi-wash",
        productName: "Tulsi Wash",
        variantLabel: "100 ml",
        sku: "FZC-TW-100",
        unitPricePaise: 60000,
        quantity: 2,
        lineTotalPaise: 120000,
      },
    ],
    shippingAddress: {
      fullName: "Asha Nair",
      phone: "9876543210",
      email: "asha@example.com",
      line1: "12 MG Road",
      line2: null,
      city: "Kochi",
      district: "Ernakulam",
      stateCode: "KL",
      stateName: "Kerala",
      pincode: "682011",
    },
    payments: [],
    reservations: [
      {
        publicId: "01RES1",
        variantPublicId: "01VAR1",
        sku: "FZC-TW-100",
        variantLabel: "100 ml",
        quantity: 2,
        status: "active",
        expiresAt: NOW,
        releasedAt: null,
        createdAt: NOW,
      },
    ],
    statusHistory: [
      {
        id: 1,
        fromStatus: null,
        toStatus: "pending_payment",
        note: "Order created",
        actorType: "admin",
        actorId: "01ADMIN1",
        actorAdminName: "Priya Admin",
        createdAt: NOW,
      },
    ],
    allowedNextStatuses: ["confirmed", "cancelled"],
    ...overrides,
  };
}

describe("order-list-url helpers", () => {
  it("parses valid URL params, rejects invalid date ranges, and omits defaults in URL serialization", () => {
    const valid = parseOrderListFiltersFromSearchParams({
      q: "FZC-1",
      status: "confirmed",
      paymentStatus: "paid",
      page: "2",
      pageSize: "50",
    });
    expect(valid.validationError).toBeNull();
    expect(valid.filters).toEqual({
      q: "FZC-1",
      status: "confirmed",
      paymentStatus: "paid",
      dateFrom: "",
      dateTo: "",
      sort: "created_desc",
      page: 2,
      pageSize: 50,
    });

    expect(buildOrderListSearchParams(DEFAULT_ORDER_LIST_FILTERS).toString()).toBe("");
    expect(buildOrderListApiParams(DEFAULT_ORDER_LIST_FILTERS).toString()).toBe("page=1&pageSize=25");

    const invalid = parseOrderListFiltersFromSearchParams({
      dateFrom: "2026-12-25",
      dateTo: "2026-12-01",
    });
    expect(invalid.validationError).toContain("End date");
    expect(invalid.filters).toEqual(DEFAULT_ORDER_LIST_FILTERS);
  });

  it("builds filter-preserving detail hrefs and rejects unsafe returnTo values", () => {
    const href = buildOrderDetailHref("FZC-20261225-000001", {
      ...DEFAULT_ORDER_LIST_FILTERS,
      status: "confirmed",
      page: 2,
    });
    expect(href).toBe("/admin/orders/FZC-20261225-000001?returnTo=status%3Dconfirmed%26page%3D2");
    expect(sanitizeOrdersReturnQuery("status=confirmed&page=2")).toBe("status=confirmed&page=2");
    expect(sanitizeOrdersReturnQuery("//evil.example")).toBe("");
    expect(sanitizeOrdersReturnQuery("https://evil.example")).toBe("");
  });
});

describe("AdminOrdersManager UI", () => {
  it("renders empty, filtered-empty, and error states", () => {
    const emptyHtml = renderToStaticMarkup(
      React.createElement(AdminOrdersManager, { initialData: EMPTY_LIST }),
    );
    expect(emptyHtml).toContain("No orders yet");

    const filteredEmptyHtml = renderToStaticMarkup(
      React.createElement(AdminOrdersManager, {
        initialData: EMPTY_LIST,
        initialFilters: { ...DEFAULT_ORDER_LIST_FILTERS, status: "confirmed" },
      }),
    );
    expect(filteredEmptyHtml).toContain("No orders match your filters");
    expect(filteredEmptyHtml).toContain("Reset filters");

    const errorHtml = renderToStaticMarkup(
      React.createElement(AdminOrdersManager, {
        initialData: EMPTY_LIST,
        initialValidationError: "End date must be on or after start date.",
      }),
    );
    expect(errorHtml).toContain("Could not load orders");
    expect(errorHtml).toContain("Retry");
  });

  it("renders desktop table, mobile cards, thumbnails, eye icons, checkboxes, inline status dropdown, and pagination", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminOrdersManager, {
        initialData: POPULATED_LIST,
        initialFilters: { ...DEFAULT_ORDER_LIST_FILTERS, status: "confirmed", page: 2 },
        canWrite: true,
      }),
    );

    expect(html).toContain("<table");
    expect(html).toContain("md:hidden");
    expect(html).toContain("FZC-20261225-000001");
    expect(html).toContain("Tulsi Face Wash");
    expect(html).toContain("+1 more");
    expect(html).toContain("Asha Nair");
    expect(html).toContain("registered");
    expect(html).toContain("Meera Rao");
    expect(html).toContain("guest");
    expect(html).toContain("returnTo=status%3Dconfirmed%26page%3D2");
    expect(html).toContain("Page 2 of 3");
    expect(html).toContain('aria-label="Select all orders on this page"');
    expect(html).toContain('aria-label="Select order FZC-20261225-000001"');
    expect(html).toContain('aria-label="View order FZC-20261225-000001"');
    expect(html).toContain('aria-label="Order status for FZC-20261225-000001"');
    const inlineSelectMatch = html.match(/<select[^>]*aria-label="Order status for FZC-20261225-000001"[^>]*>.*?<\/select>/);
    expect(inlineSelectMatch?.[0]).toBeTruthy();
    expect(inlineSelectMatch?.[0]).toContain('value="confirmed"');
    expect(inlineSelectMatch?.[0]).toContain('value="cancelled"');
    expect(inlineSelectMatch?.[0]).not.toContain('value="delivered"');
  });

  it("renders static status badge instead of inline dropdown when canWrite is false", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminOrdersManager, {
        initialData: POPULATED_LIST,
        canWrite: false,
      }),
    );
    expect(html).not.toContain('aria-label="Order status for FZC-20261225-000001"');
  });
});

describe("AdminOrderDetail UI", () => {
  it("renders order detail, items, shipping address, reservations, audit trail, and transition controls", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminOrderDetail, {
        initialOrder: makeOrderDetail(),
        canWrite: true,
        backHref: "/admin/orders?page=2",
      }),
    );

    expect(html).toContain("FZC-20261225-000001");
    expect(html).toContain("Tulsi Wash");
    expect(html).toContain("FZC-TW-100");
    expect(html).toContain("WELCOME10");
    expect(html).toContain("Ernakulam");
    expect(html).toContain("Leave at reception");
    expect(html).toContain("Priya Admin");
    expect(html).toContain("Shipping &amp; Tracking Information");
    expect(html).toContain("Save tracking details");
    expect(html).toContain("Update Status");
    expect(html).toContain('maxLength="255"');
    expect(html).toContain('value="confirmed"');
    expect(html).toContain('value="cancelled"');
    expect(html).toContain('href="/admin/orders?page=2"');
    expect(html).not.toContain("trackingTokenHash");
    expect(html).not.toContain("Refund");
  });

  it("explains when confirmation is blocked by unpaid paymentStatus and hides write controls when canWrite is false", () => {
    const unpaidHtml = renderToStaticMarkup(
      React.createElement(AdminOrderDetail, {
        initialOrder: makeOrderDetail({
          paymentStatus: "pending",
          allowedNextStatuses: ["cancelled"],
        }),
        canWrite: true,
      }),
    );
    expect(unpaidHtml).toContain("Confirmation is unavailable because payment status is");
    expect(unpaidHtml).toContain('value="cancelled"');
    expect(unpaidHtml).not.toContain('value="confirmed"');

    const readOnlyHtml = renderToStaticMarkup(
      React.createElement(AdminOrderDetail, {
        initialOrder: makeOrderDetail(),
        canWrite: false,
      }),
    );
    expect(readOnlyHtml).not.toContain("Update Status");
    expect(readOnlyHtml).not.toContain("Update status");
  });

  it("shows accurate COD restock vs non-COD cancellation confirmation messages", () => {
    const codConfirmedOrder = makeOrderDetail({
      status: "confirmed",
      paymentStatus: "pending",
      payments: [
        {
          publicId: "01PAYCOD",
          provider: "cod",
          providerOrderId: null,
          providerPaymentId: null,
          amountPaise: 115000,
          currency: "INR",
          status: "pending",
          failureReason: null,
          createdAt: NOW,
        },
      ],
    });
    expect(getOrderStatusTransitionDescription(codConfirmedOrder, "cancelled")).toBe(
      "Cancelling this confirmed COD order will automatically restore its committed inventory to stock.",
    );

    const paidRazorpayOrder = makeOrderDetail({
      status: "confirmed",
      paymentStatus: "paid",
    });
    expect(getOrderStatusTransitionDescription(paidRazorpayOrder, "cancelled")).toBe(
      "Cancelling after confirmation will not automatically restock committed inventory.",
    );

    const pendingOrder = makeOrderDetail({
      status: "pending_payment",
      paymentStatus: "pending",
    });
    expect(getOrderStatusTransitionDescription(pendingOrder, "cancelled")).toBe(
      "Cancelling this pending order will release its active inventory reservations.",
    );
  });
});
