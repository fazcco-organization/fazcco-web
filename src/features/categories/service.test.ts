import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { ConflictError, DatabaseUnavailableError, NotFoundError } from "@/lib/errors";

const mockRecordAdminAuditLog = vi.fn();

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: (...args: unknown[]) => mockRecordAdminAuditLog(...args),
}));

import { createCategory, deleteCategory, listAdminCategories, reorderCategories, updateCategory } from "./service";

const ACTOR = { adminPublicId: "01ADMIN0000000000000000000", ip: "127.0.0.1" };

function makeDuplicateError() {
  return Object.assign(new Error("Duplicate entry"), { code: "ER_DUP_ENTRY", errno: 1062 });
}

describe("categories service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles empty categories list and DB unavailability", async () => {
    const emptyDb = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) })
        .mockReturnValueOnce({
          from: () => ({
            leftJoin: () => ({
              leftJoin: () => ({
                where: () => ({
                  groupBy: () => ({
                    orderBy: () => ({
                      limit: () => ({ offset: () => Promise.resolve([]) }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
    } as unknown as FazccoDb;

    const res = await listAdminCategories({}, emptyDb);
    expect(res).toEqual({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });

    const downDb = {
      select: vi.fn(() => ({
        from: () => {
          throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
        },
      })),
    } as unknown as FazccoDb;

    await expect(listAdminCategories({}, downDb)).rejects.toThrow(DatabaseUnavailableError);
  });

  it("creates a category with auto-generated slug and records audit log", async () => {
    const now = new Date();
    const createdRow = {
      id: 10,
      publicId: "01CATNEW",
      slug: "barrier-care",
      name: "Barrier Care",
      description: null,
      imageAssetPublicId: null,
      imageUrl: null,
      sortOrder: 3,
      isActive: true,
      seoTitle: null,
      seoDescription: null,
      createdAt: now,
      updatedAt: now,
      productCount: 0,
    };

    const db = {
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
      select: vi.fn(() => ({
        from: () => ({
          leftJoin: () => ({
            leftJoin: () => ({
              where: () => ({
                groupBy: () => ({
                  limit: () => Promise.resolve([createdRow]),
                }),
              }),
            }),
          }),
        }),
      })),
    } as unknown as FazccoDb;

    const created = await createCategory({ name: "Barrier Care", sortOrder: 3 }, ACTOR, db);
    expect(created.slug).toBe("barrier-care");
    expect(created.isActive).toBe(true);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "category.create", entityType: "category" }),
      db,
    );
  });

  it("rejects duplicate slug on create with ConflictError", async () => {
    const db = {
      insert: vi.fn(() => ({
        values: vi.fn().mockRejectedValue(makeDuplicateError()),
      })),
    } as unknown as FazccoDb;

    await expect(createCategory({ name: "Daily essentials", slug: "daily-essentials" }, ACTOR, db)).rejects.toThrow(
      ConflictError,
    );
  });

  it("updates category while preserving omitted fields and logs status changes", async () => {
    const now = new Date();
    const existingRow = {
      id: 1,
      publicId: "01CAT1",
      slug: "daily-essentials",
      name: "Daily essentials",
      description: "Core routine",
      imageAssetId: null,
      sortOrder: 1,
      isActive: true,
      seoTitle: null,
      seoDescription: null,
      createdAt: now,
      updatedAt: now,
    };

    const updatedDtoRow = {
      ...existingRow,
      isActive: false,
      imageAssetPublicId: null,
      imageUrl: null,
      productCount: 0,
    };

    const setMock = vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) }));
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([existingRow]) }) }) })
        .mockReturnValueOnce({
          from: () => ({
            leftJoin: () => ({
              leftJoin: () => ({
                where: () => ({
                  groupBy: () => ({ limit: () => Promise.resolve([updatedDtoRow]) }),
                }),
              }),
            }),
          }),
        }),
      update: vi.fn(() => ({ set: setMock })),
    } as unknown as FazccoDb;

    const updated = await updateCategory("01CAT1", { isActive: false }, ACTOR, db);
    expect(updated.isActive).toBe(false);
    expect(updated.name).toBe("Daily essentials");
    expect(setMock).toHaveBeenCalledWith({ isActive: false });
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "category.status_change" }),
      db,
    );
  });

  it("prevents deleting a category referenced by products", async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([{ id: 1, slug: "daily-essentials", name: "Daily essentials" }]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 3 }]) }) }),
      delete: vi.fn(),
    };

    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as FazccoDb;

    await expect(deleteCategory("01CAT1", ACTOR, db)).rejects.toThrow(ConflictError);
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("deletes an unreferenced category and records audit log", async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([{ id: 5, slug: "empty-cat", name: "Empty Cat" }]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) }),
      delete: vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) })),
    };

    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as FazccoDb;

    const res = await deleteCategory("01CAT5", ACTOR, db);
    expect(res).toEqual({ deletedPublicId: "01CAT5" });
    expect(tx.delete).toHaveBeenCalledTimes(1);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "category.delete" }),
      db,
    );
  });

  it("reorders categories transactionally and rejects missing categories", async () => {
    const txOk = {
      select: vi.fn(() => ({
        from: () => ({
          where: () =>
            Promise.resolve([
              { id: 1, publicId: "01CAT1" },
              { id: 2, publicId: "01CAT2" },
            ]),
        }),
      })),
      update: vi.fn(() => ({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) })),
    };

    const dbOk = {
      transaction: vi.fn(async (fn: (t: typeof txOk) => Promise<unknown>) => fn(txOk)),
    } as unknown as FazccoDb;

    await reorderCategories(
      [
        { publicId: "01CAT2", sortOrder: 1 },
        { publicId: "01CAT1", sortOrder: 2 },
      ],
      ACTOR,
      dbOk,
    );
    expect(txOk.update).toHaveBeenCalledTimes(2);
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "category.reorder" }),
      dbOk,
    );

    const txMissing = {
      select: vi.fn(() => ({
        from: () => ({ where: () => Promise.resolve([{ id: 1, publicId: "01CAT1" }]) }),
      })),
    };
    const dbMissing = {
      transaction: vi.fn(async (fn: (t: typeof txMissing) => Promise<unknown>) => fn(txMissing)),
    } as unknown as FazccoDb;

    await expect(
      reorderCategories(
        [
          { publicId: "01CAT1", sortOrder: 1 },
          { publicId: "01MISSING", sortOrder: 2 },
        ],
        ACTOR,
        dbMissing,
      ),
    ).rejects.toThrow(NotFoundError);
  });
});
