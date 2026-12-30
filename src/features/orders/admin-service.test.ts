import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { adminUsers, inventoryReservations, orderAddresses, orderItems, orders, orderStatusHistory, payments } from "@/lib/db/schema";

const mockCommitOrderReservationsInTx = vi.fn();
const mockReleaseOrderReservationsInTx = vi.fn();
const mockRestockCommittedOrderReservationsInTx = vi.fn();
const mockReleaseCouponUsageInTx = vi.fn();
const mockRecordAdminAuditLogInTx = vi.fn();

vi.mock("@/features/inventory/service", () => ({
  commitOrderReservationsInTx: (...args: unknown[]) => mockCommitOrderReservationsInTx(...args),
  releaseOrderReservationsInTx: (...args: unknown[]) => mockReleaseOrderReservationsInTx(...args),
  restockCommittedOrderReservationsInTx: (...args: unknown[]) => mockRestockCommittedOrderReservationsInTx(...args),
}));

vi.mock("@/features/coupons/service", () => ({
  releaseCouponUsageInTx: (...args: unknown[]) => mockReleaseCouponUsageInTx(...args),
}));

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: vi.fn(async () => undefined),
  recordAdminAuditLogInTx: (...args: unknown[]) => mockRecordAdminAuditLogInTx(...args),
}));

import {
  assertPhase34AdminTransition,
  getAdminOrderDetail,
  getAllowedAdminOrderTransitions,
  listAdminOrders,
  transitionAdminOrderStatus,
} from "./admin-service";
import type { FazccoDb } from "@/lib/db";

const NOW = new Date("2026-12-25T10:00:00.000Z");

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    publicId: "01ORD000000000000000000042",
    orderNumber: "FZC-20261225-000042",
    status: "pending_payment",
    paymentStatus: "paid",
    currency: "INR",
    subtotalPaise: 120000,
    discountPaise: 10000,
    shippingPaise: 0,
    taxPaise: 0,
    totalPaise: 110000,
    couponCode: "WELCOME10",
    customerNotes: "Ring the bell",
    userId: 5,
    guestEmail: "asha@example.com",
    userEmail: "asha@example.com",
    userName: "Asha Nair",
    reservationExpiresAt: new Date("2026-12-25T10:20:00.000Z"),
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createTransitionMockDb(opts: {
  txOrder: ReturnType<typeof makeOrderRow> | null;
  txItems?: { variantId: number | null; quantity: number }[];
  orderUpdateAffectedRows?: number;
  failHistoryInsert?: boolean;
  detailOrder?: ReturnType<typeof makeOrderRow>;
}) {
  const insertedHistory: unknown[] = [];
  const updatedOrders: unknown[] = [];

  const tx = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => {
        if (table === orders) {
          return {
            where: vi.fn(() => ({
              limit: vi.fn(async () => (opts.txOrder ? [opts.txOrder] : [])),
            })),
          };
        }
        if (table === orderItems) {
          return {
            where: vi.fn(async () => opts.txItems ?? [{ variantId: 10, quantity: 2 }]),
          };
        }
        return { where: vi.fn(async () => []) };
      }),
    })),
    update: vi.fn((table: unknown) => ({
      set: vi.fn((vals: unknown) => ({
        where: vi.fn(async () => {
          if (table === orders) updatedOrders.push(vals);
          return [{ affectedRows: opts.orderUpdateAffectedRows ?? 1 }];
        }),
      })),
    })),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn(async (vals: unknown) => {
        if (table === orderStatusHistory) {
          if (opts.failHistoryInsert) {
            throw new Error("DB history insert failure");
          }
          insertedHistory.push(vals);
        }
        return [{ insertId: 1 }];
      }),
    })),
  };

  // Detail read after transaction commits
  const detailOrder = opts.detailOrder ?? makeOrderRow({ status: "confirmed" });
  const db = {
    transaction: vi.fn(async (fn: (txArg: unknown) => Promise<unknown>) => fn(tx)),
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => {
        if (table === orders) {
          return {
            leftJoin: vi.fn(() => ({
              where: vi.fn(() => ({
                limit: vi.fn(async () => [detailOrder]),
              })),
            })),
          };
        }
        if (table === orderItems) {
          return { where: vi.fn(async () => []) };
        }
        if (table === orderAddresses) {
          return { where: vi.fn(() => ({ limit: vi.fn(async () => []) })) };
        }
        if (table === payments) {
          return { where: vi.fn(() => ({ orderBy: vi.fn(async () => []) })) };
        }
        if (table === inventoryReservations) {
          return { leftJoin: vi.fn(() => ({ where: vi.fn(() => ({ orderBy: vi.fn(async () => []) })) })) };
        }
        if (table === orderStatusHistory) {
          return { where: vi.fn(() => ({ orderBy: vi.fn(async () => []) })) };
        }
        if (table === adminUsers) {
          return { where: vi.fn(async () => []) };
        }
        return {
          innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
          where: vi.fn(() => ({
            orderBy: vi.fn(async () => []),
            then: (resolve: (v: unknown[]) => void) => resolve([]),
          })),
        };
      }),
    })),
  };

  return {
    db: db as unknown as FazccoDb,
    tx,
    insertedHistory,
    updatedOrders,
  };
}

describe("admin order service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCommitOrderReservationsInTx.mockResolvedValue(1);
    mockReleaseOrderReservationsInTx.mockResolvedValue(1);
    mockRecordAdminAuditLogInTx.mockResolvedValue(undefined);
  });

  it("lists orders with guest/registered customer mapping and omits trackingTokenHash", async () => {
    const guestRow = makeOrderRow({
      id: 43,
      orderNumber: "FZC-20261225-000043",
      userId: null,
      userName: null,
      userEmail: null,
      guestEmail: "guest@example.com",
      shippingName: "Meera Rao",
    });
    const regRow = makeOrderRow({ shippingName: "Asha Nair" });

    let selectCall = 0;
    const db = {
      select: vi.fn(() => {
        selectCall++;
        if (selectCall === 1) {
          return {
            from: vi.fn(() => ({
              leftJoin: vi.fn(() => ({
                leftJoin: vi.fn(() => ({
                  where: vi.fn(async () => [{ count: 2 }]),
                })),
              })),
            })),
          };
        }
        if (selectCall === 2) {
          return {
            from: vi.fn(() => ({
              leftJoin: vi.fn(() => ({
                leftJoin: vi.fn(() => ({
                  where: vi.fn(() => ({
                    orderBy: vi.fn(() => ({
                      limit: vi.fn(() => ({
                        offset: vi.fn(async () => [regRow, guestRow]),
                      })),
                    })),
                  })),
                })),
              })),
            })),
          };
        }
        return {
          from: vi.fn(() => ({
            leftJoin: vi.fn(() => ({
              where: vi.fn(() => ({
                orderBy: vi.fn(async () => []),
              })),
            })),
          })),
        };
      }),
    } as unknown as FazccoDb;

    const result = await listAdminOrders({ page: 1, pageSize: 25 }, db);
    expect(result.total).toBe(2);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.customerType).toBe("registered");
    expect(result.items[0]?.customerName).toBe("Asha Nair");
    expect(result.items[1]?.customerType).toBe("guest");
    expect(result.items[1]?.customerName).toBe("Meera Rao");
    expect(result.items[1]?.customerEmail).toBe("guest@example.com");
    expect("trackingTokenHash" in result.items[0]!).toBe(false);
  });

  it("hydrates order detail with items, address, payments, reservations, admin names, and allowed transitions", async () => {
    const orderRow = makeOrderRow({ status: "pending_payment", paymentStatus: "paid" });
    const db = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === orders) {
            return {
              leftJoin: vi.fn(() => ({
                where: vi.fn(() => ({ limit: vi.fn(async () => [orderRow]) })),
              })),
            };
          }
          if (table === orderItems) {
            return {
              where: vi.fn(async () => [
                {
                  productSlugSnapshot: "tulsi-wash",
                  productNameSnapshot: "Tulsi Wash",
                  variantLabelSnapshot: "100ml",
                  skuSnapshot: "FZC-TW-100",
                  unitPricePaise: 60000,
                  quantity: 2,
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
                ]),
              })),
            };
          }
          if (table === payments) {
            return { where: vi.fn(() => ({ orderBy: vi.fn(async () => []) })) };
          }
          if (table === inventoryReservations) {
            return { leftJoin: vi.fn(() => ({ where: vi.fn(() => ({ orderBy: vi.fn(async () => []) })) })) };
          }
          if (table === orderStatusHistory) {
            return {
              where: vi.fn(() => ({
                orderBy: vi.fn(async () => [
                  {
                    id: 1,
                    fromStatus: null,
                    toStatus: "pending_payment",
                    note: "Created",
                    actorType: "admin",
                    actorId: "01ADMIN001",
                    createdAt: NOW,
                  },
                ]),
              })),
            };
          }
          if (table === adminUsers) {
            return { where: vi.fn(async () => [{ publicId: "01ADMIN001", name: "Priya Admin" }]) };
          }
          return {
            innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
            where: vi.fn(() => ({
              orderBy: vi.fn(async () => []),
              then: (resolve: (v: unknown[]) => void) => resolve([]),
            })),
          };
        }),
      })),
    } as unknown as FazccoDb;

    const detail = await getAdminOrderDetail("fzc-20261225-000042", db);
    expect(detail.orderNumber).toBe("FZC-20261225-000042");
    expect(detail.items).toHaveLength(1);
    expect(detail.shippingAddress?.city).toBe("Kochi");
    expect(detail.statusHistory[0]?.actorAdminName).toBe("Priya Admin");
    expect(detail.allowedNextStatuses).toEqual(["confirmed", "cancelled"]);
    expect("trackingTokenHash" in detail).toBe(false);
  });

  it("throws NotFoundError when order detail does not exist", async () => {
    const db = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn(() => ({ limit: vi.fn(async () => []) })),
          })),
        })),
      })),
    } as unknown as FazccoDb;

    await expect(getAdminOrderDetail("FZC-MISSING", db)).rejects.toThrow(NotFoundError);
  });

  it("enforces Phase 3.4 transition rules (payment gate and deferred refunds)", () => {
    expect(getAllowedAdminOrderTransitions({ status: "pending_payment", paymentStatus: "pending" })).toEqual([
      "cancelled",
    ]);
    expect(getAllowedAdminOrderTransitions({ status: "pending_payment", paymentStatus: "paid" })).toEqual([
      "confirmed",
      "cancelled",
    ]);
    expect(getAllowedAdminOrderTransitions({ status: "delivered", paymentStatus: "paid" })).toEqual([]);

    expect(() =>
      assertPhase34AdminTransition({ status: "pending_payment", paymentStatus: "pending" }, "confirmed"),
    ).toThrow(ConflictError);
    expect(() =>
      assertPhase34AdminTransition({ status: "delivered", paymentStatus: "paid" }, "refunded"),
    ).toThrow(ConflictError);
    expect(() =>
      assertPhase34AdminTransition({ status: "pending_payment", paymentStatus: "paid" }, "shipped"),
    ).toThrow(ConflictError);
  });

  it("rejects confirmation when paymentStatus is not paid and never commits inventory", async () => {
    const { db, updatedOrders, insertedHistory } = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "pending_payment", paymentStatus: "pending" }),
    });

    await expect(
      transitionAdminOrderStatus(
        "FZC-20261225-000042",
        { toStatus: "confirmed" },
        { adminId: 7, adminPublicId: "01ADMIN007" },
        db,
      ),
    ).rejects.toThrow(ConflictError);

    expect(mockCommitOrderReservationsInTx).not.toHaveBeenCalled();
    expect(updatedOrders).toHaveLength(0);
    expect(insertedHistory).toHaveLength(0);
    expect(mockRecordAdminAuditLogInTx).not.toHaveBeenCalled();
  });

  it("commits inventory, updates order, inserts status history with note, and logs audit atomically on paid confirmation", async () => {
    const { db, tx, updatedOrders, insertedHistory } = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "pending_payment", paymentStatus: "paid" }),
      txItems: [{ variantId: 10, quantity: 2 }],
    });

    const result = await transitionAdminOrderStatus(
      "FZC-20261225-000042",
      { toStatus: "confirmed", note: "Payment verified via gateway" },
      { adminId: 7, adminPublicId: "01ADMIN007", ip: "127.0.0.1" },
      db,
    );

    expect(result.status).toBe("confirmed");
    expect(mockCommitOrderReservationsInTx).toHaveBeenCalledTimes(1);
    expect(mockCommitOrderReservationsInTx).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        orderId: 42,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
      }),
    );
    expect(updatedOrders).toHaveLength(1);
    expect(insertedHistory).toEqual([
      expect.objectContaining({
        orderId: 42,
        fromStatus: "pending_payment",
        toStatus: "confirmed",
        note: "Payment verified via gateway",
        actorType: "admin",
        actorId: "01ADMIN007",
      }),
    ]);
    expect(mockRecordAdminAuditLogInTx).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        adminPublicId: "01ADMIN007",
        action: "order.status_updated",
        entityType: "order",
        entityId: "01ORD000000000000000000042",
      }),
    );
  });

  it("prevents order confirmation when commitOrderReservationsInTx rejects missing/expired/invalid reservations", async () => {
    mockCommitOrderReservationsInTx.mockRejectedValueOnce(new ConflictError("Order reservation has expired."));
    const { db, updatedOrders, insertedHistory } = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "pending_payment", paymentStatus: "paid" }),
    });

    await expect(
      transitionAdminOrderStatus(
        "FZC-20261225-000042",
        { toStatus: "confirmed" },
        { adminId: 7, adminPublicId: "01ADMIN007" },
        db,
      ),
    ).rejects.toThrow(ConflictError);

    expect(updatedOrders).toHaveLength(0);
    expect(insertedHistory).toHaveLength(0);
    expect(mockRecordAdminAuditLogInTx).not.toHaveBeenCalled();
  });

  it("throws ConflictError when conditional order update affects zero rows (concurrent transition)", async () => {
    const { db, insertedHistory } = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "pending_payment", paymentStatus: "paid" }),
      orderUpdateAffectedRows: 0,
    });

    await expect(
      transitionAdminOrderStatus(
        "FZC-20261225-000042",
        { toStatus: "confirmed" },
        { adminId: 7, adminPublicId: "01ADMIN007" },
        db,
      ),
    ).rejects.toThrow(ConflictError);

    expect(insertedHistory).toHaveLength(0);
    expect(mockRecordAdminAuditLogInTx).not.toHaveBeenCalled();
  });

  it("aborts transaction when status-history or audit-log insertion fails", async () => {
    const historyFail = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "confirmed", paymentStatus: "paid" }),
      failHistoryInsert: true,
    });

    await expect(
      transitionAdminOrderStatus(
        "FZC-20261225-000042",
        { toStatus: "processing" },
        { adminId: 7, adminPublicId: "01ADMIN007" },
        historyFail.db,
      ),
    ).rejects.toThrow("DB history insert failure");
    expect(mockRecordAdminAuditLogInTx).not.toHaveBeenCalled();

    const auditFail = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "confirmed", paymentStatus: "paid" }),
    });
    mockRecordAdminAuditLogInTx.mockRejectedValueOnce(new Error("Audit DB error"));

    await expect(
      transitionAdminOrderStatus(
        "FZC-20261225-000042",
        { toStatus: "processing" },
        { adminId: 7, adminPublicId: "01ADMIN007" },
        auditFail.db,
      ),
    ).rejects.toThrow("Audit DB error");
  });

  it("releases active reservations on pre-commit cancellation and does NOT restock on post-commit cancellation", async () => {
    const preCommit = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "pending_payment", paymentStatus: "pending" }),
      detailOrder: makeOrderRow({ status: "cancelled", paymentStatus: "pending" }),
    });

    await transitionAdminOrderStatus(
      "FZC-20261225-000042",
      { toStatus: "cancelled", note: "Customer requested cancel" },
      { adminId: 7, adminPublicId: "01ADMIN007" },
      preCommit.db,
    );
    expect(mockReleaseOrderReservationsInTx).toHaveBeenCalledTimes(1);
    expect(mockCommitOrderReservationsInTx).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mockRecordAdminAuditLogInTx.mockResolvedValue(undefined);

    const postCommit = createTransitionMockDb({
      txOrder: makeOrderRow({ status: "confirmed", paymentStatus: "paid" }),
      detailOrder: makeOrderRow({ status: "cancelled", paymentStatus: "paid" }),
    });

    await transitionAdminOrderStatus(
      "FZC-20261225-000042",
      { toStatus: "cancelled", note: "Cancelled after confirmation" },
      { adminId: 7, adminPublicId: "01ADMIN007" },
      postCommit.db,
    );
    expect(mockReleaseOrderReservationsInTx).not.toHaveBeenCalled();
    expect(mockCommitOrderReservationsInTx).not.toHaveBeenCalled();
  });
});
