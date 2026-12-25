import { describe, expect, it, vi } from "vitest";
import type { DbExecutor } from "@/lib/db";
import { inventory, inventoryMovements, inventoryReservations } from "@/lib/db/schema";
import { ConflictError } from "@/lib/errors";
import { commitOrderReservationsInTx } from "./service";

type MockReservationRow = {
  id: number;
  publicId: string;
  variantId: number;
  orderId: number;
  quantity: number;
  status: "active" | "committed" | "released" | "expired";
  expiresAt: Date;
  releasedAt: Date | null;
  createdAt: Date;
};

function createMockTx(opts: {
  reservations: MockReservationRow[];
  resAffectedRows?: number | number[];
  invAffectedRows?: number | number[];
}) {
  const resQueue = Array.isArray(opts.resAffectedRows) ? [...opts.resAffectedRows] : null;
  const invQueue = Array.isArray(opts.invAffectedRows) ? [...opts.invAffectedRows] : null;

  const updatedTables: unknown[] = [];
  const insertedMovements: unknown[] = [];

  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(async () => opts.reservations),
        })),
      })),
    })),
    update: vi.fn((table: unknown) => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => {
          updatedTables.push(table);
          if (table === inventoryReservations) {
            const rows = resQueue ? (resQueue.shift() ?? 1) : (opts.resAffectedRows ?? 1);
            return [{ affectedRows: rows }];
          }
          if (table === inventory) {
            const rows = invQueue ? (invQueue.shift() ?? 1) : (opts.invAffectedRows ?? 1);
            return [{ affectedRows: rows }];
          }
          return [{ affectedRows: 1 }];
        }),
      })),
    })),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn(async (val: unknown) => {
        if (table === inventoryMovements) {
          insertedMovements.push(val);
        }
        return [{ insertId: 1 }];
      }),
    })),
  };

  return { tx: tx as unknown as DbExecutor, updatedTables, insertedMovements };
}

function makeRes(overrides: Partial<MockReservationRow> = {}): MockReservationRow {
  return {
    id: 1,
    publicId: "01RES000000000000000000001",
    variantId: 10,
    orderId: 99,
    quantity: 2,
    status: "active",
    expiresAt: new Date("2026-12-25T12:00:00.000Z"),
    releasedAt: null,
    createdAt: new Date("2026-12-25T10:00:00.000Z"),
    ...overrides,
  };
}

const NOW = new Date("2026-12-25T11:00:00.000Z");

describe("commitOrderReservationsInTx", () => {
  it("commits all active reservations atomically and records delta=0 order_committed movements", async () => {
    const reservations = [
      makeRes({ id: 1, variantId: 10, quantity: 2 }),
      makeRes({ id: 2, variantId: 20, quantity: 3 }),
    ];
    const { tx, updatedTables, insertedMovements } = createMockTx({ reservations });

    const committedCount = await commitOrderReservationsInTx(tx, {
      orderId: 99,
      expectedItems: [
        { variantId: 10, quantity: 2 },
        { variantId: 20, quantity: 3 },
      ],
      actorAdminId: 7,
      now: NOW,
    });

    expect(committedCount).toBe(2);
    expect(updatedTables).toEqual([inventoryReservations, inventory, inventoryReservations, inventory]);
    expect(insertedMovements).toEqual([
      {
        variantId: 10,
        delta: 0,
        reason: "order_committed",
        referenceType: "order",
        referenceId: "99",
        note: "onHand -2; reserved -2; available unchanged",
        actorAdminId: 7,
      },
      {
        variantId: 20,
        delta: 0,
        reason: "order_committed",
        referenceType: "order",
        referenceId: "99",
        note: "onHand -3; reserved -3; available unchanged",
        actorAdminId: 7,
      },
    ]);
  });

  it("rejects empty order items or items missing variantId", async () => {
    const { tx } = createMockTx({ reservations: [makeRes()] });
    await expect(
      commitOrderReservationsInTx(tx, { orderId: 99, expectedItems: [], actorAdminId: 7, now: NOW }),
    ).rejects.toThrow(ConflictError);

    await expect(
      commitOrderReservationsInTx(tx, {
        orderId: 99,
        expectedItems: [{ variantId: null, quantity: 1 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);
  });

  it("rejects missing reservations", async () => {
    const { tx, updatedTables } = createMockTx({ reservations: [] });
    await expect(
      commitOrderReservationsInTx(tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);
    expect(updatedTables).toHaveLength(0);
  });

  it.each(["committed", "released", "expired"] as const)(
    "rejects orders with non-active (%s) reservation rows without mutating inventory",
    async (badStatus) => {
      const { tx, updatedTables, insertedMovements } = createMockTx({
        reservations: [
          makeRes({ id: 1, variantId: 10, quantity: 2, status: "active" }),
          makeRes({ id: 2, variantId: 20, quantity: 1, status: badStatus }),
        ],
      });

      await expect(
        commitOrderReservationsInTx(tx, {
          orderId: 99,
          expectedItems: [
            { variantId: 10, quantity: 2 },
            { variantId: 20, quantity: 1 },
          ],
          actorAdminId: 7,
          now: NOW,
        }),
      ).rejects.toThrow(ConflictError);

      expect(updatedTables).toHaveLength(0);
      expect(insertedMovements).toHaveLength(0);
    },
  );

  it("rejects expired active reservations (expiresAt <= now) without mutating inventory", async () => {
    const { tx, updatedTables, insertedMovements } = createMockTx({
      reservations: [makeRes({ expiresAt: new Date("2026-12-25T11:00:00.000Z") })],
    });

    await expect(
      commitOrderReservationsInTx(tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);

    expect(updatedTables).toHaveLength(0);
    expect(insertedMovements).toHaveLength(0);
  });

  it("rejects duplicate reservation rows for the same variantId", async () => {
    const { tx, updatedTables } = createMockTx({
      reservations: [
        makeRes({ id: 1, variantId: 10, quantity: 1 }),
        makeRes({ id: 2, variantId: 10, quantity: 1 }),
      ],
    });

    await expect(
      commitOrderReservationsInTx(tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);

    expect(updatedTables).toHaveLength(0);
  });

  it("rejects unexpected reservation variants or quantity mismatches", async () => {
    const unexpected = createMockTx({
      reservations: [
        makeRes({ id: 1, variantId: 10, quantity: 2 }),
        makeRes({ id: 2, variantId: 999, quantity: 1 }),
      ],
    });
    await expect(
      commitOrderReservationsInTx(unexpected.tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);
    expect(unexpected.updatedTables).toHaveLength(0);

    const mismatch = createMockTx({
      reservations: [makeRes({ id: 1, variantId: 10, quantity: 1 })],
    });
    await expect(
      commitOrderReservationsInTx(mismatch.tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);
    expect(mismatch.updatedTables).toHaveLength(0);
  });

  it("throws ConflictError if reservation status or inventory row fails conditional update", async () => {
    const concurrentRes = createMockTx({
      reservations: [makeRes({ id: 1, variantId: 10, quantity: 2 })],
      resAffectedRows: 0,
    });
    await expect(
      commitOrderReservationsInTx(concurrentRes.tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);
    expect(concurrentRes.insertedMovements).toHaveLength(0);

    const concurrentInv = createMockTx({
      reservations: [makeRes({ id: 1, variantId: 10, quantity: 2 })],
      invAffectedRows: 0,
    });
    await expect(
      commitOrderReservationsInTx(concurrentInv.tx, {
        orderId: 99,
        expectedItems: [{ variantId: 10, quantity: 2 }],
        actorAdminId: 7,
        now: NOW,
      }),
    ).rejects.toThrow(ConflictError);
    expect(concurrentInv.insertedMovements).toHaveLength(0);
  });
});
