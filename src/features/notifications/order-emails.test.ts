import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  notifications,
  orderAddresses,
  orderItems,
  orders,
  payments,
  users,
} from "@/lib/db/schema";

const mockGetServerEnv = vi.fn();
const mockIsOrderEmailConfigured = vi.fn();

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return {
    ...actual,
    getServerEnv: () => mockGetServerEnv(),
    isOrderEmailConfigured: () => mockIsOrderEmailConfigured(),
  };
});

import {
  notifyOrderStatusTransitionSafe,
  processPendingOrderNotifications,
} from "./order-emails";
import { renderOrderStatusEmail, type OrderEmailPayload } from "./order-email-templates";
import { GET as processNotificationsGet, POST as processNotificationsPost } from "@/app/api/jobs/process-notifications/route";
import type { FazccoDb } from "@/lib/db";

const NOW = new Date("2026-12-28T10:00:00.000Z");

type OutboxRow = {
  id: number;
  publicId: string;
  channel: "email" | "whatsapp";
  eventKey: string;
  recipient: string;
  templateName: string;
  payloadJson: string;
  status: "pending" | "sent" | "failed";
  attempts: number;
  providerRef: string | null;
  lastError: string | null;
  nextAttemptAt: Date;
  sentAt: Date | null;
};

function createOrderEmailMockDb(opts: {
  order?: {
    id: number;
    orderNumber: string;
    currency: string;
    subtotalPaise: number;
    discountPaise: number;
    shippingPaise: number;
    taxPaise: number;
    totalPaise: number;
    guestEmail: string;
    userEmail: string | null;
    userName: string | null;
    createdAt: Date;
  };
  items?: {
    productNameSnapshot: string;
    variantLabelSnapshot: string;
    quantity: number;
    lineTotalPaise: number;
  }[];
  address?: {
    fullName: string;
    email: string;
    line1: string;
    line2: string | null;
    city: string;
    district: string;
    stateName: string;
    pincode: string;
  } | null;
  paymentProvider?: "cod" | "razorpay";
  initialOutbox?: OutboxRow[];
  claimAffectedRows?: number;
}) {
  const outbox: OutboxRow[] = [...(opts.initialOutbox ?? [])];
  let nextId = outbox.length + 1;
  let selectCall = 0;

  const db = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => {
        if (table === orders) {
          return {
            leftJoin: vi.fn(() => ({
              where: vi.fn(() => ({
                limit: vi.fn(async () => (opts.order ? [opts.order] : [])),
              })),
            })),
          };
        }
        if (table === orderItems) {
          return {
            where: vi.fn(async () => opts.items ?? []),
          };
        }
        if (table === orderAddresses) {
          return {
            where: vi.fn(() => ({
              limit: vi.fn(async () => (opts.address ? [opts.address] : [])),
            })),
          };
        }
        if (table === payments) {
          return {
            where: vi.fn(() => ({
              orderBy: vi.fn(() => ({
                limit: vi.fn(async () => (opts.paymentProvider ? [{ provider: opts.paymentProvider }] : [])),
              })),
            })),
          };
        }
        if (table === notifications) {
          selectCall++;
          return {
            where: vi.fn(() => ({
              orderBy: vi.fn(() => ({
                limit: vi.fn(async () => (selectCall === 1 ? [...outbox] : [])),
              })),
            })),
          };
        }
        void users;
        return { where: vi.fn(async () => []) };
      }),
    })),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn((vals: Record<string, unknown>) => ({
        $returningId: vi.fn(async () => {
          if (table === notifications) {
            const dup = outbox.find(
              (r) => r.channel === vals.channel && r.eventKey === vals.eventKey && r.recipient === vals.recipient,
            );
            if (dup) {
              const err = new Error("Duplicate entry") as Error & { code: string };
              err.code = "ER_DUP_ENTRY";
              throw err;
            }
            const id = nextId++;
            outbox.push({
              id,
              publicId: String(vals.publicId),
              channel: vals.channel as "email" | "whatsapp",
              eventKey: String(vals.eventKey),
              recipient: String(vals.recipient),
              templateName: String(vals.templateName),
              payloadJson: String(vals.payloadJson),
              status: "pending",
              attempts: 0,
              providerRef: null,
              lastError: null,
              nextAttemptAt: vals.nextAttemptAt as Date,
              sentAt: null,
            });
            return [{ id }];
          }
          return [{ id: 1 }];
        }),
      })),
    })),
    update: vi.fn((table: unknown) => ({
      set: vi.fn((vals: Record<string, unknown>) => ({
        where: vi.fn(async () => {
          if (table === notifications) {
            // If this is a claim update (sets attempts via sql and nextAttemptAt)
            if ("attempts" in vals) {
              if (opts.claimAffectedRows === 0) {
                return [{ affectedRows: 0 }];
              }
              const target = outbox[outbox.length - 1];
              if (target) {
                target.attempts += 1;
                target.nextAttemptAt = vals.nextAttemptAt as Date;
              }
              return [{ affectedRows: 1 }];
            }
            const target = outbox[outbox.length - 1];
            if (target) {
              if (vals.status) target.status = vals.status as OutboxRow["status"];
              if ("sentAt" in vals) target.sentAt = (vals.sentAt as Date | null) ?? null;
              if ("providerRef" in vals) target.providerRef = (vals.providerRef as string | null) ?? null;
              if ("lastError" in vals) target.lastError = (vals.lastError as string | null) ?? null;
              if (vals.nextAttemptAt) target.nextAttemptAt = vals.nextAttemptAt as Date;
            }
            return [{ affectedRows: 1 }];
          }
          return [{ affectedRows: 1 }];
        }),
      })),
    })),
  };

  return { db: db as unknown as FazccoDb, outbox };
}

const sampleOrder = {
  id: 101,
  orderNumber: "FZC-20261228-000101",
  currency: "INR",
  subtotalPaise: 120000,
  discountPaise: 0,
  shippingPaise: 0,
  taxPaise: 0,
  totalPaise: 120000,
  guestEmail: "guest@example.com",
  userEmail: null,
  userName: null,
  createdAt: NOW,
};

const sampleItems = [
  {
    productNameSnapshot: "Saffron Glow Serum",
    variantLabelSnapshot: "30 ml",
    quantity: 1,
    lineTotalPaise: 120000,
  },
];

const sampleAddress = {
  fullName: "Meera Rao",
  email: "guest@example.com",
  line1: "42 MG Road",
  line2: null,
  city: "Kochi",
  district: "Ernakulam",
  stateName: "Kerala",
  pincode: "682011",
};

describe("Order status email templates & Brevo outbox", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerEnv.mockReturnValue({
      NEXT_PUBLIC_SITE_URL: "https://fazcco.com",
      BREVO_API_KEY: "test-brevo-key",
      BREVO_SENDER_EMAIL: "orders@fazcco.com",
      BREVO_SENDER_NAME: "FAZCCO",
      CRON_SECRET: "test-cron-secret",
    });
    mockIsOrderEmailConfigured.mockReturnValue(true);
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ messageId: "<msg-123@brevo>" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("sends confirmation email for COD orders with COD reminder, logo URL, tracking link, and missing tracking ID notice", async () => {
    const { db, outbox } = createOrderEmailMockDb({
      order: sampleOrder,
      items: sampleItems,
      address: sampleAddress,
      paymentProvider: "cod",
    });

    const res = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: null },
      db,
    );

    expect(res).toEqual({ enqueued: true, sent: true, reason: "sent" });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.status).toBe("sent");
    expect(outbox[0]?.providerRef).toBe("<msg-123@brevo>");

    const fetchMock = vi.mocked(globalThis.fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.to).toEqual([{ email: "guest@example.com", name: "Meera Rao" }]);
    expect(body.subject).toBe("Your FAZCCO Order is Confirmed! — FZC-20261228-000101");
    expect(body.htmlContent).toContain("https://fazcco.com/images/fazcco-butterfly.png");
    expect(body.htmlContent).toContain("https://fazcco.com/track-order?order=FZC-20261228-000101");
    expect(body.htmlContent).toContain("Cash on Delivery Reminder");
    expect(body.htmlContent).toContain("Your tracking ID will be shared once your order is dispatched.");
    expect(body.textContent).toContain("Saffron Glow Serum");
  });

  it("sends confirmation email for Razorpay orders to registered customer email without COD reminder", async () => {
    const { db } = createOrderEmailMockDb({
      order: {
        ...sampleOrder,
        guestEmail: "fallback@example.com",
        userEmail: "asha@example.com",
        userName: "Asha Nair",
      },
      items: sampleItems,
      address: sampleAddress,
      paymentProvider: "razorpay",
    });

    const res = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: "pending_payment" },
      db,
    );

    expect(res.sent).toBe(true);
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body));
    expect(body.to).toEqual([{ email: "asha@example.com", name: "Asha Nair" }]);
    expect(body.htmlContent).toContain("Online Payment (Razorpay)");
    expect(body.htmlContent).not.toContain("Cash on Delivery Reminder");
  });

  it("sends shipping email on shipped transition and logs safely when tracking ID or courier is missing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db } = createOrderEmailMockDb({
      order: sampleOrder,
      items: sampleItems,
      address: sampleAddress,
      paymentProvider: "razorpay",
    });

    const res = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "shipped", fromStatus: "packed" },
      db,
    );

    expect(res.sent).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(
      "[order-email] Shipped notification missing courier tracking details",
      expect.objectContaining({
        orderNumber: sampleOrder.orderNumber,
        hasTrackingId: false,
        hasCourierName: false,
      }),
    );

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body));
    expect(body.subject).toBe("Your FAZCCO Order Has Been Shipped! — FZC-20261228-000101");
    expect(body.htmlContent).toContain("Tracking details will be updated on your order tracking page shortly.");
    expect(body.htmlContent).not.toContain("Estimated Delivery");
    warnSpy.mockRestore();
  });

  it("sends delivery email on delivered transition", async () => {
    const { db } = createOrderEmailMockDb({
      order: sampleOrder,
      items: sampleItems,
      address: sampleAddress,
      paymentProvider: "razorpay",
    });

    const res = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "delivered", fromStatus: "out_for_delivery" },
      db,
    );

    expect(res.sent).toBe(true);
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body));
    expect(body.subject).toBe("Your FAZCCO Order Has Been Delivered! — FZC-20261228-000101");
    expect(body.htmlContent).toContain("Thank you for choosing FAZCCO");
  });

  it("does NOT send any email for out_for_delivery, processing, cancelled, or duplicate status updates", async () => {
    const { db } = createOrderEmailMockDb({
      order: sampleOrder,
      items: sampleItems,
      address: sampleAddress,
      paymentProvider: "cod",
    });

    for (const status of ["out_for_delivery", "processing", "packed", "cancelled", "pending_payment", "payment_review"] as const) {
      const res = await notifyOrderStatusTransitionSafe(
        { orderNumber: sampleOrder.orderNumber, toStatus: status, fromStatus: "confirmed" },
        db,
      );
      expect(res).toEqual({ enqueued: false, sent: false, reason: "status_not_notifiable" });
    }

    // Duplicate confirmed event is blocked by unique outbox key
    const first = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: "pending_payment" },
      db,
    );
    const second = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: "pending_payment" },
      db,
    );

    expect(first.sent).toBe(true);
    expect(second).toEqual({ enqueued: false, sent: false, reason: "already_enqueued" });
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1);
  });

  it("handles Brevo API failures safely without throwing and records retry metadata", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ code: "unauthorized", message: "bad key" }), { status: 500 }),
    ) as unknown as typeof fetch;

    const { db, outbox } = createOrderEmailMockDb({
      order: sampleOrder,
      items: sampleItems,
      address: sampleAddress,
      paymentProvider: "razorpay",
    });

    const res = await notifyOrderStatusTransitionSafe(
      { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: "pending_payment" },
      db,
    );

    expect(res).toEqual({ enqueued: true, sent: false, reason: "brevo_failed" });
    expect(outbox[0]?.status).toBe("failed");
    expect(outbox[0]?.attempts).toBe(1);
    expect(outbox[0]?.lastError).toContain("500");
    errSpy.mockRestore();
  });

  it("retries failed/pending notifications and prevents concurrent duplicate sends", async () => {
    const samplePayload: OrderEmailPayload = {
      orderNumber: sampleOrder.orderNumber,
      orderDateIso: NOW.toISOString(),
      customerName: "Meera Rao",
      paymentMethod: "cod",
      currency: "INR",
      subtotalPaise: 120000,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 120000,
      items: [
        {
          productName: "Saffron Glow Serum",
          variantLabel: "30 ml",
          quantity: 1,
          lineTotalPaise: 120000,
        },
      ],
      shippingAddress: sampleAddress,
      siteUrl: "https://fazcco.com",
    };

    const { db: retryDb, outbox: retryOutbox } = createOrderEmailMockDb({
      initialOutbox: [
        {
          id: 1,
          publicId: "01NOTIF1",
          channel: "email",
          eventKey: "order_status:FZC-20261228-000101:confirmed",
          recipient: "guest@example.com",
          templateName: "order_confirmed",
          payloadJson: JSON.stringify(samplePayload),
          status: "failed",
          attempts: 1,
          providerRef: null,
          lastError: "Brevo 500",
          nextAttemptAt: new Date(NOW.getTime() - 1000),
          sentAt: null,
        },
      ],
    });

    const summary = await processPendingOrderNotifications(retryDb, { now: NOW });
    expect(summary).toEqual({ scanned: 1, sent: 1, failed: 0, skipped: 0 });
    expect(retryOutbox[0]?.status).toBe("sent");
    expect(retryOutbox[0]?.attempts).toBe(2);

    // Concurrent claim loses (affectedRows === 0) and does not call Brevo again
    const { db: concurrentDb } = createOrderEmailMockDb({
      initialOutbox: [
        {
          id: 2,
          publicId: "01NOTIF2",
          channel: "email",
          eventKey: "order_status:FZC-20261228-000101:shipped",
          recipient: "guest@example.com",
          templateName: "order_shipped",
          payloadJson: JSON.stringify(samplePayload),
          status: "pending",
          attempts: 0,
          providerRef: null,
          lastError: null,
          nextAttemptAt: new Date(NOW.getTime() - 1000),
          sentAt: null,
        },
      ],
      claimAffectedRows: 0,
    });

    const concurrentSummary = await processPendingOrderNotifications(concurrentDb, { now: NOW });
    expect(concurrentSummary).toEqual({ scanned: 1, sent: 0, failed: 0, skipped: 1 });
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1);
  });

  it("renders shipped template with tracking ID, courier, and ETA only when explicitly provided", () => {
    const rendered = renderOrderStatusEmail("order_shipped", {
      orderNumber: "FZC-20261228-000102",
      orderDateIso: NOW.toISOString(),
      customerName: "Asha Nair",
      paymentMethod: "razorpay",
      currency: "INR",
      subtotalPaise: 99900,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 99900,
      items: [{ productName: "Tulsi Wash", variantLabel: "100 ml", quantity: 1, lineTotalPaise: 99900 }],
      shippingAddress: sampleAddress,
      trackingId: "BLUEDART-998877",
      courierName: "Blue Dart",
      estimatedDeliveryDate: "31 Dec 2026",
      siteUrl: "https://fazcco.com",
    });

    expect(rendered.htmlContent).toContain("BLUEDART-998877");
    expect(rendered.htmlContent).toContain("Blue Dart");
    expect(rendered.htmlContent).toContain("31 Dec 2026");
  });

  it("authorizes /api/jobs/process-notifications with CRON_SECRET", async () => {
    const unauth = await processNotificationsGet(
      new Request("https://fazcco.com/api/jobs/process-notifications", { method: "GET" }),
    );
    expect(unauth.status).toBe(401);
    expect(typeof processNotificationsPost).toBe("function");
  });

  it("uses canonical production domain for tracking and logo URLs and never emits localhost", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      mockGetServerEnv.mockReturnValue({
        NEXT_PUBLIC_SITE_URL: "https://fazcco-web-two.vercel.app",
        BREVO_API_KEY: "test-brevo-key",
        BREVO_SENDER_EMAIL: "orders@fazcco.com",
        BREVO_SENDER_NAME: "FAZCCO",
        CRON_SECRET: "test-cron-secret",
      });

      const { db } = createOrderEmailMockDb({
        order: sampleOrder,
        items: sampleItems,
        address: sampleAddress,
        paymentProvider: "cod",
      });

      const res = await notifyOrderStatusTransitionSafe(
        { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: null },
        db,
      );

      expect(res).toEqual({ enqueued: true, sent: true, reason: "sent" });
      const fetchMock = vi.mocked(globalThis.fetch);
      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      expect(body.htmlContent).toContain("https://fazcco-web-two.vercel.app/images/fazcco-butterfly.png");
      expect(body.htmlContent).toContain(
        "https://fazcco-web-two.vercel.app/track-order?order=FZC-20261228-000101",
      );
      expect(body.textContent).toContain(
        "https://fazcco-web-two.vercel.app/track-order?order=FZC-20261228-000101",
      );
      expect(body.htmlContent).not.toContain("localhost");
      expect(body.textContent).not.toContain("localhost");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses to send order emails with localhost URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      mockGetServerEnv.mockReturnValue({
        NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
        BREVO_API_KEY: "test-brevo-key",
        BREVO_SENDER_EMAIL: "orders@fazcco.com",
        BREVO_SENDER_NAME: "FAZCCO",
        CRON_SECRET: "test-cron-secret",
      });

      const { db, outbox } = createOrderEmailMockDb({
        order: sampleOrder,
        items: sampleItems,
        address: sampleAddress,
        paymentProvider: "cod",
      });

      const res = await notifyOrderStatusTransitionSafe(
        { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: null },
        db,
      );

      expect(res).toEqual({ enqueued: false, sent: false, reason: "internal_error" });
      expect(outbox).toHaveLength(0);
      expect(vi.mocked(globalThis.fetch)).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("allows localhost URL in development mode", async () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      mockGetServerEnv.mockReturnValue({
        NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
        BREVO_API_KEY: "test-brevo-key",
        BREVO_SENDER_EMAIL: "orders@fazcco.com",
        BREVO_SENDER_NAME: "FAZCCO",
        CRON_SECRET: "test-cron-secret",
      });

      const { db } = createOrderEmailMockDb({
        order: sampleOrder,
        items: sampleItems,
        address: sampleAddress,
        paymentProvider: "cod",
      });

      const res = await notifyOrderStatusTransitionSafe(
        { orderNumber: sampleOrder.orderNumber, toStatus: "confirmed", fromStatus: null },
        db,
      );

      expect(res).toEqual({ enqueued: true, sent: true, reason: "sent" });
      const fetchMock = vi.mocked(globalThis.fetch);
      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      expect(body.htmlContent).toContain("http://localhost:3000/track-order?order=FZC-20261228-000101");
      expect(body.htmlContent).toContain("http://localhost:3000/images/fazcco-butterfly.png");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
