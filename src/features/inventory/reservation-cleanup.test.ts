import { describe, expect, it, vi } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { inventory, inventoryMovements, inventoryReservations, orders, orderStatusHistory } from "@/lib/db/schema";
import { releaseExpiredReservations } from "./service";

type MockOrder = {
  id: number;
  status: "pending_payment" | "confirmed" | "cancelled";
  paymentStatus: "pending" | "paid" | "failed";
  reservationExpiresAt: Date | null;
};

type MockReservation = {
  id: number;
  variantId: number;
  orderId: number;
  quantity: number;
  status: "active" | "committed" | "released" | "expired";
  expiresAt: Date;
};

function createReservationCleanupMockDb(opts: {
  order: MockOrder;
  reservations: MockReservation[];
}) {
  const state = {
    order: { ...opts.order },
    reservations: opts.reservations.map((r) => ({ ...r })),
    inventoryDecrements: [] as { variantId: number; qty: number }[],
    statusHistoryInserts: 0,
    movementInserts: 0,
  };

  const makeExecutor = () => ({
    select: vi.fn((fields?: unknown) => ({
      from: vi.fn((table: unknown) => ({
        where: vi.fn(() => {
          if (table === inventoryReservations && fields && typeof fields === "object" && "orderId" in fields) {
            return {
              limit: vi.fn(async () =>
                state.reservations
                  .filter((r) => r.status === "active")
                  .map((r) => ({ orderId: r.orderId })),
              ),
            };
          }
          if (table === orders) {
            return {
              limit: vi.fn(async () => [state.order]),
            };
          }
          if (table === inventoryReservations) {
            return Promise.resolve(state.reservations.filter((r) => r.status === "active"));
          }
          return { limit: vi.fn(async () => []) };
        }),
      })),
    })),
    update: vi.fn((table: unknown) => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn(async () => {
          if (table === inventoryReservations) {
            const active = state.reservations.find((r) => r.status === "active");
            if (!active) return [{ affectedRows: 0 }];
            active.status = (values.status as MockReservation["status"]) ?? "expired";
            return [{ affectedRows: 1 }];
          }
          if (table === inventory) {
            state.inventoryDecrements.push({ variantId: 10, qty: 1 });
            return [{ affectedRows: 1 }];
          }
          if (table === orders) {
            if (state.order.status !== "pending_payment" || state.order.paymentStatus === "paid") {
              return [{ affectedRows: 0 }];
            }
            state.order.status = "cancelled";
            state.order.paymentStatus = "failed";
            return [{ affectedRows: 1 }];
          }
          return [{ affectedRows: 0 }];
        }),
      })),
    })),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn(async () => {
        if (table === inventoryMovements) state.movementInserts++;
        if (table === orderStatusHistory) state.statusHistoryInserts++;
        return [{ insertId: 1 }];
      }),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(async () => [{ affectedRows: 0 }]),
    })),
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(makeExecutor())),
  });

  return { db: makeExecutor() as unknown as FazccoDb, state };
}

const NOW = new Date("2026-12-28T12:00:00.000Z");
const EXPIRED = new Date("2026-12-28T11:39:00.000Z");
const VALID_FUTURE = new Date("2026-12-28T12:19:00.000Z");

describe("releaseExpiredReservations (lazy + scheduled cleanup safety)", () => {
  it("releases expired pending_payment reservations promptly and cancels the unpaid order", async () => {
    const { db, state } = createReservationCleanupMockDb({
      order: { id: 101, status: "pending_payment", paymentStatus: "pending", reservationExpiresAt: EXPIRED },
      reservations: [{ id: 1, variantId: 10, orderId: 101, quantity: 2, status: "active", expiresAt: EXPIRED }],
    });

    const result = await releaseExpiredReservations(db, NOW, { variantIds: [10], limit: 20 });

    expect(result).toEqual({ ordersCancelled: 1, reservationsReleased: 1 });
    expect(state.reservations[0]?.status).toBe("expired");
    expect(state.order.status).toBe("cancelled");
    expect(state.order.paymentStatus).toBe("failed");
    expect(state.inventoryDecrements).toHaveLength(1);
    expect(state.statusHistoryInserts).toBe(1);
  });

  it("protects valid unexpired reservations from premature release", async () => {
    const { db, state } = createReservationCleanupMockDb({
      order: { id: 102, status: "pending_payment", paymentStatus: "pending", reservationExpiresAt: VALID_FUTURE },
      reservations: [{ id: 2, variantId: 10, orderId: 102, quantity: 2, status: "active", expiresAt: VALID_FUTURE }],
    });

    const result = await releaseExpiredReservations(db, NOW, { variantIds: [10], limit: 20 });

    expect(result).toEqual({ ordersCancelled: 0, reservationsReleased: 0 });
    expect(state.reservations[0]?.status).toBe("active");
    expect(state.order.status).toBe("pending_payment");
    expect(state.inventoryDecrements).toHaveLength(0);
  });

  it("never releases stock belonging to paid or confirmed orders", async () => {
    const { db, state } = createReservationCleanupMockDb({
      order: { id: 103, status: "confirmed", paymentStatus: "paid", reservationExpiresAt: EXPIRED },
      reservations: [{ id: 3, variantId: 10, orderId: 103, quantity: 2, status: "active", expiresAt: EXPIRED }],
    });

    const result = await releaseExpiredReservations(db, NOW, { variantIds: [10], limit: 20 });

    expect(result).toEqual({ ordersCancelled: 0, reservationsReleased: 0 });
    expect(state.reservations[0]?.status).toBe("active");
    expect(state.order.status).toBe("confirmed");
    expect(state.order.paymentStatus).toBe("paid");
    expect(state.inventoryDecrements).toHaveLength(0);
  });

  it("handles concurrent cleanup runs safely without double-releasing stock", async () => {
    const { db, state } = createReservationCleanupMockDb({
      order: { id: 104, status: "pending_payment", paymentStatus: "pending", reservationExpiresAt: EXPIRED },
      reservations: [{ id: 4, variantId: 10, orderId: 104, quantity: 1, status: "active", expiresAt: EXPIRED }],
    });

    const [r1, r2] = await Promise.all([
      releaseExpiredReservations(db, NOW, { variantIds: [10], limit: 20 }),
      releaseExpiredReservations(db, NOW, { variantIds: [10], limit: 20 }),
    ]);

    expect(r1.reservationsReleased + r2.reservationsReleased).toBe(1);
    expect(r1.ordersCancelled + r2.ordersCancelled).toBe(1);
    expect(state.inventoryDecrements).toHaveLength(1);
  });
});
