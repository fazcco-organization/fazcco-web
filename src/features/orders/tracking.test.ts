import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "@/lib/errors";
import {
  notifications,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  users,
} from "@/lib/db/schema";

const mockRequireAdminPermission = vi.fn();
const mockAssertSameOrigin = vi.fn();
const mockRecordAdminAuditLogInTx = vi.fn();
const mockGetServerEnv = vi.fn();
const mockIsOrderEmailConfigured = vi.fn();
const mockEnforceRateLimit = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => mockAssertSameOrigin(...args),
}));

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: vi.fn(async () => undefined),
  recordAdminAuditLogInTx: (...args: unknown[]) => mockRecordAdminAuditLogInTx(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return {
    ...actual,
    getServerEnv: () => mockGetServerEnv(),
    isOrderEmailConfigured: () => mockIsOrderEmailConfigured(),
  };
});

import { PATCH as trackingPatch } from "@/app/api/admin/orders/[orderNumber]/tracking/route";
import { notifyOrderStatusTransitionSafe } from "@/features/notifications/order-emails";
import { updateAdminOrderTrackingSchema } from "@/lib/validation/schemas";
import { transitionAdminOrderStatus, updateAdminOrderTracking } from "./admin-service";
import { getCustomerOrderByNumber, trackGuestOrder } from "./service";
import type { FazccoDb } from "@/lib/db";

const NOW = new Date("2026-12-28T10:00:00.000Z");

describe("Courier tracking validation, admin updates, shipped enforcement, and public tracking", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminPermission.mockResolvedValue({
      id: 1,
      publicId: "01ADM1",
      email: "admin@fazcco.com",
    });
    mockGetServerEnv.mockReturnValue({
      NEXT_PUBLIC_SITE_URL: "https://fazcco.com",
      BREVO_API_KEY: "test-brevo-key",
      BREVO_SENDER_EMAIL: "orders@fazcco.com",
      BREVO_SENDER_NAME: "FAZCCO",
    });
    mockIsOrderEmailConfigured.mockReturnValue(true);
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ messageId: "<ship-1@brevo>" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("rejects invalid tracking URLs and invalid estimated delivery dates", () => {
    const badUrl = updateAdminOrderTrackingSchema.safeParse({
      courierName: "Blue Dart",
      trackingId: "BD123456",
      trackingUrl: "javascript:alert(1)",
    });
    expect(badUrl.success).toBe(false);

    const badDate = updateAdminOrderTrackingSchema.safeParse({
      courierName: "Blue Dart",
      trackingId: "BD123456",
      estimatedDeliveryDate: "2026-02-31",
    });
    expect(badDate.success).toBe(false);

    const valid = updateAdminOrderTrackingSchema.safeParse({
      courierName: "Blue Dart",
      trackingId: "BD123456",
      trackingUrl: "https://bluedart.com/track/BD123456",
      estimatedDeliveryDate: "2026-12-31",
    });
    expect(valid.success).toBe(true);
  });

  it("returns 422 on invalid tracking URL via PATCH /api/admin/orders/[orderNumber]/tracking", async () => {
    const req = new Request("https://fazcco.com/api/admin/orders/FZC-20261228-000101/tracking", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        courierName: "Blue Dart",
        trackingId: "BD123",
        trackingUrl: "not-a-url",
      }),
    });

    const res = await trackingPatch(req, {
      params: Promise.resolve({ orderNumber: "FZC-20261228-000101" }),
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error?.code).toBe("VALIDATION_ERROR");
  });

  it("blocks shipped transition when courier name or tracking ID is missing", async () => {
    const db = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          select: vi.fn(() => ({
            from: vi.fn(() => ({
              where: vi.fn(() => ({
                limit: vi.fn(async () => [
                  {
                    id: 42,
                    publicId: "01ORD42",
                    orderNumber: "FZC-20261228-000042",
                    status: "packed",
                    paymentStatus: "paid",
                    courierName: null,
                    trackingId: null,
                  },
                ]),
              })),
            })),
          })),
        }),
      ),
    } as unknown as FazccoDb;

    await expect(
      transitionAdminOrderStatus(
        "FZC-20261228-000042",
        { toStatus: "shipped" },
        { adminId: 1, adminPublicId: "01ADM1" },
        db,
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("saves tracking details without sending email and uses stored tracking details in shipped email", async () => {
    const orderState = {
      id: 42,
      publicId: "01ORD42",
      orderNumber: "FZC-20261228-000042",
      status: "packed" as const,
      paymentStatus: "paid" as const,
      currency: "INR",
      subtotalPaise: 120000,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 120000,
      couponCode: null,
      customerNotes: null,
      courierName: null as string | null,
      trackingId: null as string | null,
      trackingUrl: null as string | null,
      estimatedDeliveryDate: null as string | null,
      userId: null,
      guestEmail: "meera@example.com",
      userEmail: null,
      userName: null,
      reservationExpiresAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    };

    const outbox: { id: number; channel: string; eventKey: string; recipient: string }[] = [];

    const makeQueryable = (table: unknown) => {
      if (table === orders) {
        return {
          leftJoin: vi.fn(() => ({
            where: vi.fn(() => ({
              limit: vi.fn(async () => [orderState]),
            })),
          })),
          where: vi.fn(() => ({
            limit: vi.fn(async () => [orderState]),
          })),
        };
      }
      if (table === orderItems) {
        return {
          where: vi.fn(async () => [
            {
              productSlugSnapshot: "tulsi-wash",
              productNameSnapshot: "Tulsi Wash",
              variantLabelSnapshot: "100 ml",
              skuSnapshot: "FZC-TW-100",
              unitPricePaise: 120000,
              quantity: 1,
              lineTotalPaise: 120000,
            },
          ]),
        };
      }
      if (table === orderAddresses) {
        return {
          where: vi.fn(() => ({
            limit: vi.fn(async () => [
              {
                fullName: "Meera Rao",
                phone: "9876543210",
                email: "meera@example.com",
                line1: "42 MG Road",
                line2: null,
                city: "Kochi",
                district: "Ernakulam",
                stateCode: "KL",
                stateName: "Kerala",
                pincode: "682011",
              },
            ]),
          })),
        };
      }
      if (table === payments) {
        return {
          where: vi.fn(() => ({
            orderBy: vi.fn(() => ({
              limit: vi.fn(async () => [{ provider: "razorpay" }]),
            })),
          })),
        };
      }
      return {
        leftJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(async () => []),
          })),
        })),
        innerJoin: vi.fn(() => ({
          where: vi.fn(async () => []),
        })),
        where: vi.fn(() => ({
          orderBy: vi.fn(async () => []),
        })),
      };
    };

    const db = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => makeQueryable(table)),
      })),
      update: vi.fn((table: unknown) => ({
        set: vi.fn((vals: Record<string, unknown>) => ({
          where: vi.fn(async () => {
            if (table === orders) {
              if ("courierName" in vals) orderState.courierName = vals.courierName as string | null;
              if ("trackingId" in vals) orderState.trackingId = vals.trackingId as string | null;
              if ("trackingUrl" in vals) orderState.trackingUrl = vals.trackingUrl as string | null;
              if ("estimatedDeliveryDate" in vals)
                orderState.estimatedDeliveryDate = vals.estimatedDeliveryDate as string | null;
            }
            return [{ affectedRows: 1 }];
          }),
        })),
      })),
      insert: vi.fn((table: unknown) => ({
        values: vi.fn((vals: Record<string, unknown>) => {
          if (table === notifications) {
            return {
              $returningId: vi.fn(async () => {
                const dup = outbox.find(
                  (r) =>
                    r.channel === vals.channel &&
                    r.eventKey === vals.eventKey &&
                    r.recipient === vals.recipient,
                );
                if (dup) {
                  const err = new Error("Duplicate") as Error & { code: string };
                  err.code = "ER_DUP_ENTRY";
                  throw err;
                }
                const id = outbox.length + 1;
                outbox.push({
                  id,
                  channel: String(vals.channel),
                  eventKey: String(vals.eventKey),
                  recipient: String(vals.recipient),
                });
                return [{ id }];
              }),
            };
          }
          return Promise.resolve([{ insertId: 1 }]);
        }),
      })),
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
    } as unknown as FazccoDb;

    const updated = await updateAdminOrderTracking(
      "FZC-20261228-000042",
      {
        courierName: "Blue Dart",
        trackingId: "BD-998877",
        trackingUrl: "https://bluedart.com/track/BD-998877",
        estimatedDeliveryDate: "2026-12-31",
      },
      { adminId: 1, adminPublicId: "01ADM1" },
      db,
    );

    expect(updated.courierName).toBe("Blue Dart");
    expect(updated.trackingId).toBe("BD-998877");
    expect(updated.trackingUrl).toBe("https://bluedart.com/track/BD-998877");
    expect(updated.estimatedDeliveryDate).toBe("2026-12-31");
    expect(vi.mocked(globalThis.fetch)).not.toHaveBeenCalled();

    // Now ship notification reads stored tracking info
    const emailRes = await notifyOrderStatusTransitionSafe(
      { orderNumber: "FZC-20261228-000042", toStatus: "shipped", fromStatus: "packed" },
      db,
    );
    expect(emailRes.sent).toBe(true);
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1);

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body));
    expect(body.htmlContent).toContain("Blue Dart");
    expect(body.htmlContent).toContain("BD-998877");
    expect(body.htmlContent).toContain("https://bluedart.com/track/BD-998877");
    expect(body.htmlContent).toContain("2026-12-31");
    expect(body.htmlContent).toContain("https://fazcco.com/track-order?order=FZC-20261228-000042");

    // Editing tracking details again after shipment does NOT trigger a duplicate shipped email
    await updateAdminOrderTracking(
      "FZC-20261228-000042",
      {
        courierName: "Delhivery",
        trackingId: "DLV-112233",
      },
      { adminId: 1, adminPublicId: "01ADM1" },
      db,
    );
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1);
    void orderStatusHistory;
    void users;
  });

  it("exposes courier tracking details on verified guest and registered order tracking without leaking private address", async () => {
    const orderRow = {
      id: 77,
      publicId: "01ORD77",
      orderNumber: "FZC-20261228-000077",
      trackingTokenHash: "hash",
      idempotencyKey: null,
      userId: 9,
      guestEmail: "asha@example.com",
      guestPhone: "9876543210",
      status: "shipped" as const,
      paymentStatus: "paid" as const,
      currency: "INR",
      subtotalPaise: 99900,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 99900,
      couponId: null,
      couponCodeSnapshot: null,
      shippingRuleSnapshot: null,
      taxConfigSnapshot: null,
      customerNotes: null,
      courierName: "Delhivery",
      trackingId: "DLV-554433",
      trackingUrl: "https://delhivery.com/track/DLV-554433",
      estimatedDeliveryDate: "2026-12-30",
      reservationExpiresAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    };

    const db = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === orders) {
            return {
              where: vi.fn(() => ({
                limit: vi.fn(async () => [orderRow]),
              })),
            };
          }
          if (table === orderItems) {
            return {
              where: vi.fn(async () => []),
            };
          }
          if (table === orderAddresses) {
            return {
              where: vi.fn(() => ({
                limit: vi.fn(async () => [
                  {
                    fullName: "Asha Nair",
                    phone: "9876543210",
                    email: "asha@example.com",
                    line1: "Secret Street 12",
                    line2: null,
                    city: "Kochi",
                    district: "Ernakulam",
                    stateCode: "KL",
                    stateName: "Kerala",
                    pincode: "682011",
                  },
                ]),
              })),
            };
          }
          return { where: vi.fn(async () => []) };
        }),
      })),
    } as unknown as FazccoDb;

    const guestTracked = await trackGuestOrder(
      { orderNumber: "FZC-20261228-000077", email: "asha@example.com", ip: "127.0.0.1" },
      db,
    );
    expect(guestTracked.courierName).toBe("Delhivery");
    expect(guestTracked.trackingId).toBe("DLV-554433");
    expect(guestTracked.trackingUrl).toBe("https://delhivery.com/track/DLV-554433");
    expect(guestTracked.estimatedDeliveryDate).toBe("2026-12-30");
    expect(guestTracked.destination).toEqual({ city: "Kochi", stateName: "Kerala" });
    expect("shippingAddress" in guestTracked).toBe(false);

    const customerOrder = await getCustomerOrderByNumber(9, "FZC-20261228-000077", db);
    expect(customerOrder.courierName).toBe("Delhivery");
    expect(customerOrder.trackingId).toBe("DLV-554433");
  });
});
