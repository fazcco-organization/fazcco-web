import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";

const mockRecordAdminAuditLog = vi.fn();

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: (...args: unknown[]) => mockRecordAdminAuditLog(...args),
}));

import {
  adjustInventoryStock,
  classifyStockStatus,
  computeAvailableStock,
  listVariantMovements,
  updateInventoryThreshold,
} from "./admin-service";

const ACTOR = { adminId: 1, adminPublicId: "01ADMIN1", ip: "127.0.0.1" };

describe("inventory calculations & admin service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes available stock and classifies stock status accurately", () => {
    expect(computeAvailableStock(10, 3)).toBe(7);
    expect(computeAvailableStock(2, 5)).toBe(0);

    expect(classifyStockStatus(0, 5)).toBe("out_of_stock");
    expect(classifyStockStatus(5, 5)).toBe("low_stock");
    expect(classifyStockStatus(1, 5)).toBe("low_stock");
    expect(classifyStockStatus(6, 5)).toBe("in_stock");
  });

  it("performs increase, decrease, and set adjustments with movement & audit logging", async () => {
    const makeTx = (onHand: number, reserved: number, affectedRows = 1) => ({
      select: vi.fn(() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ variantId: 10, sku: "FW-100", onHand, reserved }]),
            }),
          }),
        }),
      })),
      update: vi.fn(() => ({
        set: () => ({
          where: () => Promise.resolve([{ affectedRows }]),
        }),
      })),
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
    });

    // Increase
    const txInc = makeTx(10, 2);
    const dbInc = { transaction: vi.fn(async (fn: (t: typeof txInc) => Promise<unknown>) => fn(txInc)) } as unknown as FazccoDb;
    const inc = await adjustInventoryStock(
      "01VAR1",
      { mode: "increase", quantity: 5, reason: "manual_increase", note: "New batch" },
      ACTOR,
      dbInc,
    );
    expect(inc).toEqual({ variantPublicId: "01VAR1", onHand: 15, reserved: 2, available: 13, delta: 5 });
    expect(txInc.insert).toHaveBeenCalledTimes(1);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "inventory.adjust" }), dbInc);

    // Decrease
    const txDec = makeTx(15, 2);
    const dbDec = { transaction: vi.fn(async (fn: (t: typeof txDec) => Promise<unknown>) => fn(txDec)) } as unknown as FazccoDb;
    const dec = await adjustInventoryStock(
      "01VAR1",
      { mode: "decrease", quantity: 3, reason: "manual_decrease", note: "Damaged units" },
      ACTOR,
      dbDec,
    );
    expect(dec).toEqual({ variantPublicId: "01VAR1", onHand: 12, reserved: 2, available: 10, delta: -3 });

    // Set exact
    const txSet = makeTx(12, 2);
    const dbSet = { transaction: vi.fn(async (fn: (t: typeof txSet) => Promise<unknown>) => fn(txSet)) } as unknown as FazccoDb;
    const setRes = await adjustInventoryStock(
      "01VAR1",
      { mode: "set", quantity: 8, reason: "manual_correction", note: "Cycle count" },
      ACTOR,
      dbSet,
    );
    expect(setRes).toEqual({ variantPublicId: "01VAR1", onHand: 8, reserved: 2, available: 6, delta: -4 });
  });

  it("prevents on_hand < reserved, unchanged set quantity, and concurrent modification conflicts", async () => {
    const makeDb = (onHand: number, reserved: number, affectedRows = 1) => {
      const tx = {
        select: vi.fn(() => ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ variantId: 10, sku: "FW-100", onHand, reserved }]),
              }),
            }),
          }),
        })),
        update: vi.fn(() => ({
          set: () => ({
            where: () => Promise.resolve([{ affectedRows }]),
          }),
        })),
        insert: vi.fn(),
      };
      return { transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)), tx };
    };

    // Decrease below reserved -> ConflictError
    const below = makeDb(5, 4);
    await expect(
      adjustInventoryStock(
        "01VAR1",
        { mode: "decrease", quantity: 2, reason: "manual_decrease", note: "Try below reserved" },
        ACTOR,
        below as unknown as FazccoDb,
      ),
    ).rejects.toThrow(ConflictError);
    expect(below.tx.update).not.toHaveBeenCalled();

    // Unchanged exact quantity -> ValidationError
    const same = makeDb(5, 2);
    await expect(
      adjustInventoryStock(
        "01VAR1",
        { mode: "set", quantity: 5, reason: "manual_correction", note: "No change" },
        ACTOR,
        same as unknown as FazccoDb,
      ),
    ).rejects.toThrow(ValidationError);

    // Concurrent modification (affectedRows = 0) -> ConflictError
    const race = makeDb(10, 2, 0);
    await expect(
      adjustInventoryStock(
        "01VAR1",
        { mode: "decrease", quantity: 3, reason: "manual_decrease", note: "Concurrent race" },
        ACTOR,
        race as unknown as FazccoDb,
      ),
    ).rejects.toThrow(ConflictError);
    expect(race.tx.insert).not.toHaveBeenCalled();
  });

  it("updates low_stock_threshold and records audit log", async () => {
    const tx = {
      select: vi.fn(() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ variantId: 10, sku: "FW-100", previousThreshold: 5 }]),
            }),
          }),
        }),
      })),
      update: vi.fn(() => ({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) })),
    };
    const db = { transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) } as unknown as FazccoDb;

    const res = await updateInventoryThreshold("01VAR1", 12, ACTOR, db);
    expect(res).toEqual({ variantPublicId: "01VAR1", lowStockThreshold: 12 });
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "inventory.threshold_update" }),
      db,
    );
  });

  it("lists variant movements with manual/order classification and throws NotFoundError for missing variant", async () => {
    const now = new Date();
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: () => ({
            innerJoin: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: () =>
                    Promise.resolve([
                      {
                        variantId: 10,
                        productName: "Face Wash",
                        variantLabel: "100 ml",
                        sku: "FW-100",
                        onHand: 10,
                        reserved: 2,
                      },
                    ]),
                }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 2 }]) }) })
        .mockReturnValueOnce({
          from: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: () =>
                      Promise.resolve([
                        {
                          id: 2,
                          delta: -2,
                          reason: "order_reserved",
                          referenceType: "order",
                          referenceId: "99",
                          note: "Stock reserved for pending order",
                          actorAdminName: null,
                          createdAt: now,
                        },
                        {
                          id: 1,
                          delta: 10,
                          reason: "initial_stock",
                          referenceType: "admin_adjustment",
                          referenceId: "01ADMIN1",
                          note: "Opening stock",
                          actorAdminName: "Super Admin",
                          createdAt: now,
                        },
                      ]),
                  }),
                }),
              }),
            }),
          }),
        }),
    } as unknown as FazccoDb;

    const hist = await listVariantMovements("01VAR1", { reasonGroup: "all", page: 1 }, db);
    expect(hist.available).toBe(8);
    expect(hist.items[0]?.category).toBe("order");
    expect(hist.items[1]?.category).toBe("manual");

    const missingDb = {
      select: vi.fn(() => ({
        from: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: () => Promise.resolve([]),
              }),
            }),
          }),
        }),
      })),
    } as unknown as FazccoDb;

    await expect(listVariantMovements("01MISSING", {}, missingDb)).rejects.toThrow(NotFoundError);
  });
});
