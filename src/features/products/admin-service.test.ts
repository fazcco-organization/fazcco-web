import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { ConflictError, DatabaseUnavailableError, ValidationError } from "@/lib/errors";

const mockRecordAdminAuditLog = vi.fn();

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: (...args: unknown[]) => mockRecordAdminAuditLog(...args),
}));

import { createAdminProduct, deleteAdminProduct, listAdminProducts, updateAdminProduct } from "./admin-service";

const ACTOR = { adminPublicId: "01ADMIN0000000000000000000", ip: "127.0.0.1" };

function makeDuplicateError() {
  return Object.assign(new Error("Duplicate entry"), { code: "ER_DUP_ENTRY", errno: 1062 });
}

describe("admin product service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles empty product list and DB unavailability", async () => {
    const emptyDb = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) })
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({ offset: () => Promise.resolve([]) }),
              }),
            }),
          }),
        }),
    } as unknown as FazccoDb;

    const res = await listAdminProducts({}, emptyDb);
    expect(res).toEqual({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });

    const downDb = {
      select: vi.fn(() => ({
        from: () => {
          throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
        },
      })),
    } as unknown as FazccoDb;

    await expect(listAdminProducts({}, downDb)).rejects.toThrow(DatabaseUnavailableError);
  });

  it("creates product with variants, 0-stock inventory, categories, and audit log", async () => {
    const now = new Date();
    const insertedValues: unknown[] = [];

    const tx = {
      select: vi.fn(() => ({
        from: () => ({
          where: () => Promise.resolve([{ id: 1, publicId: "01CAT1" }]),
        }),
      })),
      insert: vi.fn(() => ({
        values: (val: unknown) => {
          insertedValues.push(val);
          return {
            $returningId: () => Promise.resolve([{ id: 10 }]),
          };
        },
      })),
    };

    const detailSelect = vi
      .fn()
      // product row
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: () =>
              Promise.resolve([
                {
                  id: 10,
                  publicId: "01PRODNEW",
                  slug: "gentle-face-wash",
                  name: "Gentle Face Wash",
                  stepLabel: "Cleanse",
                  description: "A gentle daily cleanser.",
                  status: "draft",
                  isFeatured: false,
                  packStyle: "pump",
                  tint: "#e5d6bb",
                  seoTitle: null,
                  seoDescription: null,
                  createdAt: now,
                  updatedAt: now,
                },
              ]),
          }),
        }),
      })
      // categories
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: () => Promise.resolve([{ publicId: "01CAT1", slug: "daily-essentials", name: "Daily essentials", isPrimary: true }]),
            }),
          }),
        }),
      })
      // variants
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () =>
                Promise.resolve([
                  {
                    id: 20,
                    publicId: "01VAR1",
                    sku: "GFW-100",
                    label: "100 ml",
                    pricePaise: 49900,
                    salePricePaise: null,
                    sortOrder: 0,
                    isActive: true,
                    onHand: 0,
                    reserved: 0,
                    lowStockThreshold: 5,
                  },
                ]),
            }),
          }),
        }),
      })
      // images
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: () => Promise.resolve([]),
            }),
          }),
        }),
      })
      // hasProductHistory: order_items (prod), order_items (var), inventory_reservations, inventory_movements
      .mockReturnValue({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) });

    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      select: detailSelect,
    } as unknown as FazccoDb;

    const created = await createAdminProduct(
      {
        name: "Gentle Face Wash",
        stepLabel: "Cleanse",
        description: "A gentle daily cleanser.",
        packStyle: "pump",
        categoryIds: ["01CAT1"],
        variants: [{ label: "100 ml", sku: "GFW-100", pricePaise: 49900 }],
      },
      ACTOR,
      db,
    );

    expect(created.slug).toBe("gentle-face-wash");
    expect(created.variants[0]?.onHand).toBe(0);
    expect(created.canDelete).toBe(true);
    // Inventory insert ensures onHand: 0, reserved: 0
    expect(insertedValues).toContainEqual(expect.objectContaining({ variantId: 10, onHand: 0, reserved: 0 }));
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "product.create", entityType: "product" }),
      db,
    );
  });

  it("rejects duplicate slug or SKU with ConflictError", async () => {
    const tx = {
      insert: vi.fn(() => ({
        values: () => ({
          $returningId: () => Promise.reject(makeDuplicateError()),
        }),
      })),
    };
    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as FazccoDb;

    await expect(
      createAdminProduct(
        {
          name: "Duplicate",
          description: "Duplicate slug test.",
          variants: [{ label: "100 ml", sku: "DUP-1", pricePaise: 10000 }],
        },
        ACTOR,
        db,
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("prevents publishing as active without an active variant or category", async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([{ id: 1, publicId: "01P1", slug: "p1", status: "draft" }]),
            }),
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([]) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([]) }) }),
    };
    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as FazccoDb;

    await expect(updateAdminProduct("01P1", { status: "active" }, ACTOR, db)).rejects.toThrow(ValidationError);
  });

  it("blocks deleting a product that has order or inventory history", async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({ limit: () => Promise.resolve([{ id: 1, slug: "toner", name: "Toner" }]) }),
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ id: 10 }]) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 1 }]) }) })
        .mockReturnValue({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) }),
      delete: vi.fn(),
    };
    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as FazccoDb;

    await expect(deleteAdminProduct("01P1", ACTOR, db)).rejects.toThrow(ConflictError);
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("deletes a product with no history and records audit log", async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({ limit: () => Promise.resolve([{ id: 2, slug: "draft-prod", name: "Draft Prod" }]) }),
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ id: 20 }]) }) })
        .mockReturnValue({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) }),
      delete: vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) })),
    };
    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as FazccoDb;

    const res = await deleteAdminProduct("01P2", ACTOR, db);
    expect(res).toEqual({ deletedPublicId: "01P2" });
    expect(tx.delete).toHaveBeenCalledTimes(1);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "product.delete" }),
      db,
    );
  });
});
