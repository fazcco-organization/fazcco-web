import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";

const mockRecordAdminAuditLog = vi.fn();
const mockVerifyCloudinaryUploadResponse = vi.fn();
const mockDestroyCloudinaryAsset = vi.fn();

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLog: (...args: unknown[]) => mockRecordAdminAuditLog(...args),
}));

vi.mock("@/lib/cloudinary", () => ({
  verifyCloudinaryUploadResponse: (...args: unknown[]) => mockVerifyCloudinaryUploadResponse(...args),
  destroyCloudinaryAsset: (...args: unknown[]) => mockDestroyCloudinaryAsset(...args),
}));

import {
  MAX_DELETION_ATTEMPTS,
  listMediaAssets,
  processMediaDeletionQueue,
  registerMediaAsset,
  requestMediaAssetDeletion,
  updateMediaAssetMetadata,
} from "./service";

const ACTOR = { adminPublicId: "01ADMIN0000000000000000000", ip: "127.0.0.1" };

describe("media service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists media assets with pagination and usage counts", async () => {
    const now = new Date();
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 1 }]) }) })
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({
                  offset: () =>
                    Promise.resolve([
                      {
                        id: 5,
                        publicId: "01MEDIA5",
                        provider: "cloudinary",
                        providerPublicId: "fazcco/media/serum",
                        secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/serum.webp",
                        resourceType: "image",
                        format: "webp",
                        width: 1000,
                        height: 1000,
                        bytes: 120000,
                        altText: "Face Serum",
                        createdAt: now,
                        updatedAt: now,
                      },
                    ]),
                }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: () => ({ where: () => ({ groupBy: () => Promise.resolve([{ assetId: 5, count: 2 }]) }) }),
        })
        .mockReturnValueOnce({
          from: () => ({ where: () => ({ groupBy: () => Promise.resolve([{ assetId: 5, count: 1 }]) }) }),
        }),
    } as unknown as FazccoDb;

    const result = await listMediaAssets({ page: 1, pageSize: 24 }, db);
    expect(result.total).toBe(1);
    expect(result.items[0]?.productUsageCount).toBe(2);
    expect(result.items[0]?.categoryUsageCount).toBe(1);
    expect(result.items[0]?.isInUse).toBe(true);
  });

  it("registers a verified Cloudinary upload and handles duplicate providerPublicId with 409", async () => {
    const now = new Date();
    mockVerifyCloudinaryUploadResponse.mockReturnValue({
      providerPublicId: "fazcco/media/lip-balm",
      secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/lip-balm.jpg",
      resourceType: "image",
      format: "jpg",
      width: 1000,
      height: 1000,
      bytes: 122514,
    });

    const db = {
      insert: vi.fn(() => ({ values: () => Promise.resolve() })),
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: 1,
                    publicId: "01NEWMEDIA",
                    provider: "cloudinary",
                    providerPublicId: "fazcco/media/lip-balm",
                    secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/lip-balm.jpg",
                    resourceType: "image",
                    format: "jpg",
                    width: 1000,
                    height: 1000,
                    bytes: 122514,
                    altText: "Beetroot Lip Balm",
                    createdAt: now,
                    updatedAt: now,
                  },
                ]),
            }),
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ groupBy: () => Promise.resolve([]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ groupBy: () => Promise.resolve([]) }) }) }),
    } as unknown as FazccoDb;

    const asset = await registerMediaAsset(
      {
        providerPublicId: "fazcco/media/lip-balm",
        version: 1,
        signature: "sig",
        secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/lip-balm.jpg",
        resourceType: "image",
        format: "jpg",
        width: 1000,
        height: 1000,
        bytes: 122514,
        altText: "Beetroot Lip Balm",
      },
      ACTOR,
      db,
    );

    expect(asset.providerPublicId).toBe("fazcco/media/lip-balm");
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "media.register", entityType: "media_asset" }),
      db,
    );

    const dupDb = {
      insert: vi.fn(() => ({
        values: () => Promise.reject(Object.assign(new Error("Dup"), { code: "ER_DUP_ENTRY", errno: 1062 })),
      })),
    } as unknown as FazccoDb;

    await expect(
      registerMediaAsset(
        {
          providerPublicId: "fazcco/media/lip-balm",
          version: 1,
          signature: "sig",
          secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/lip-balm.jpg",
          resourceType: "image",
          format: "jpg",
          width: 1000,
          height: 1000,
          bytes: 122514,
        },
        ACTOR,
        dupDb,
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("updates alt text metadata and records audit log", async () => {
    const now = new Date();
    const row = {
      id: 2,
      publicId: "01MEDIA2",
      provider: "cloudinary",
      providerPublicId: "fazcco/media/toner",
      secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/toner.jpg",
      resourceType: "image",
      format: "jpg",
      width: 1600,
      height: 1600,
      bytes: 88011,
      altText: "Updated alt",
      createdAt: now,
      updatedAt: now,
    };

    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([row]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([row]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ groupBy: () => Promise.resolve([]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ groupBy: () => Promise.resolve([]) }) }) }),
      update: vi.fn(() => ({ set: () => ({ where: () => Promise.resolve() }) })),
    } as unknown as FazccoDb;

    const updated = await updateMediaAssetMetadata("01MEDIA2", { altText: "Updated alt" }, ACTOR, db);
    expect(updated.altText).toBe("Updated alt");
    expect(mockRecordAdminAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "media.update", entityId: "01MEDIA2" }),
      db,
    );
  });

  it("blocks deletion when referenced by product_images or categories.image_asset_id", async () => {
    const assetRow = {
      id: 10,
      publicId: "01REF",
      provider: "cloudinary",
      providerPublicId: "fazcco/media/ref",
      resourceType: "image",
    };

    const makeRefDb = (prodCount: number, catCount: number) =>
      ({
        transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            select: vi
              .fn()
              .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([assetRow]) }) }) })
              .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: prodCount }]) }) })
              .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: catCount }]) }) }),
          }),
      }) as unknown as FazccoDb;

    await expect(requestMediaAssetDeletion("01REF", ACTOR, makeRefDb(1, 0))).rejects.toThrow(ConflictError);
    await expect(requestMediaAssetDeletion("01REF", ACTOR, makeRefDb(0, 1))).rejects.toThrow(ConflictError);
  });

  it("deletes unreferenced asset, enqueues deletion, and attempts opportunistic Cloudinary destroy", async () => {
    const assetRow = {
      id: 11,
      publicId: "01UNREF",
      provider: "cloudinary",
      providerPublicId: "fazcco/media/unref",
      resourceType: "image",
    };
    mockDestroyCloudinaryAsset.mockResolvedValueOnce({ result: "ok" });

    const db = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          select: vi
            .fn()
            .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([assetRow]) }) }) })
            .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) })
            .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) }),
          delete: vi.fn(() => ({ where: () => Promise.resolve() })),
          insert: vi.fn(() => ({ values: () => ({ $returningId: () => Promise.resolve([{ id: 99 }]) }) })),
        }),
      update: vi.fn(() => ({
        set: () => ({
          where: () => Promise.resolve([{ affectedRows: 1 }]),
        }),
      })),
      insert: vi.fn(() => ({ values: () => Promise.resolve() })),
    } as unknown as FazccoDb;

    const res = await requestMediaAssetDeletion("01UNREF", ACTOR, db);
    expect(res).toEqual({ deleted: true, publicId: "01UNREF", remoteStatus: "deleted" });
    expect(mockDestroyCloudinaryAsset).toHaveBeenCalledWith("fazcco/media/unref", "image");
  });

  it("throws NotFoundError when deleting missing asset", async () => {
    const db = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          select: vi.fn(() => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) })),
        }),
    } as unknown as FazccoDb;

    await expect(requestMediaAssetDeletion("01MISSING", ACTOR, db)).rejects.toThrow(NotFoundError);
  });

  it("processes media deletion queue with concurrent claim protection, retries, and max-attempt failure", async () => {
    const candidates = [
      { id: 1, providerPublicId: "fazcco/media/ok", resourceType: "image", attempts: 0 },
      { id: 2, providerPublicId: "fazcco/media/claimed-by-other", resourceType: "image", attempts: 0 },
      { id: 3, providerPublicId: "fazcco/media/retry", resourceType: "image", attempts: 1 },
      { id: 4, providerPublicId: "fazcco/media/exhausted", resourceType: "image", attempts: MAX_DELETION_ATTEMPTS - 1 },
    ];

    mockDestroyCloudinaryAsset
      .mockResolvedValueOnce({ result: "ok" })
      .mockRejectedValueOnce(new Error("Temporary network error"))
      .mockRejectedValueOnce(new Error("Permanent failure"));

    const updateSetCalls: Record<string, unknown>[] = [];
    const updateMock = vi.fn(() => ({
      set: (payload: Record<string, unknown>) => {
        updateSetCalls.push(payload);
        return {
          where: () => {
            if (payload.status === "failed" && payload.lastError === "Processing lease expired after maximum deletion attempts.") {
              return Promise.resolve([{ affectedRows: 0 }]);
            }
            if (payload.status === "processing") {
              // Item 2 fails claim (affectedRows: 0), others succeed
              const claimIndex = updateSetCalls.filter((c) => c.status === "processing").length;
              return Promise.resolve([{ affectedRows: claimIndex === 2 ? 0 : 1 }]);
            }
            return Promise.resolve([{ affectedRows: 1 }]);
          },
        };
      },
    }));

    const db = {
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => Promise.resolve(candidates),
            }),
          }),
        }),
      })),
      update: updateMock,
      insert: vi.fn(() => ({ values: () => Promise.resolve() })),
    } as unknown as FazccoDb;

    const before = Date.now();
    const summary = await processMediaDeletionQueue({ batchSize: 10 }, db);
    expect(summary).toEqual({
      claimed: 3,
      deleted: 1,
      rescheduled: 1,
      failed: 1,
    });

    // Claim sets status=processing + SQL attempts+1, and error handler does NOT double-count attempts
    const claimPayloads = updateSetCalls.filter((c) => c.status === "processing");
    expect(claimPayloads).toHaveLength(4);
    for (const c of claimPayloads) {
      expect(c.attempts).toBeDefined();
    }

    const pendingReschedule = updateSetCalls.find((c) => c.status === "pending");
    expect(pendingReschedule).toBeDefined();
    expect(pendingReschedule?.attempts).toBeUndefined();
    // Claimed attempt for item 3 was 1 + 1 = 2 -> backoff 2^2 = 4 minutes
    const backoffMs = (pendingReschedule?.nextAttemptAt as Date).getTime() - before;
    expect(backoffMs).toBeGreaterThanOrEqual(3.5 * 60_000);
    expect(backoffMs).toBeLessThanOrEqual(4.5 * 60_000);

    expect(updateSetCalls).toContainEqual(expect.objectContaining({ status: "deleted", lastError: null }));
    expect(updateSetCalls).toContainEqual(expect.objectContaining({ status: "failed", lastError: "Permanent failure" }));
  });

  it("sets a 5-minute processing lease on claim, reclaims expired processing leases, and terminalizes exhausted expired processing jobs", async () => {
    const expiredProcessingItem = {
      id: 21,
      providerPublicId: "fazcco/media/crashed-worker",
      resourceType: "image",
      attempts: 1,
    };

    mockDestroyCloudinaryAsset.mockResolvedValueOnce({ result: "not found" });

    const before = Date.now();
    const updateSetCalls: Record<string, unknown>[] = [];
    const db = {
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => Promise.resolve([expiredProcessingItem]),
            }),
          }),
        }),
      })),
      update: vi.fn(() => ({
        set: (payload: Record<string, unknown>) => {
          updateSetCalls.push(payload);
          return {
            where: () => Promise.resolve([{ affectedRows: 1 }]),
          };
        },
      })),
      insert: vi.fn(() => ({ values: () => Promise.resolve() })),
    } as unknown as FazccoDb;

    const summary = await processMediaDeletionQueue({ batchSize: 10 }, db);
    // 1 expired exhausted item terminalized + 1 claimed & deleted via idempotent "not found"
    expect(summary).toEqual({ claimed: 1, deleted: 1, rescheduled: 0, failed: 1 });

    const terminalizedPayload = updateSetCalls.find(
      (c) => c.status === "failed" && c.lastError === "Processing lease expired after maximum deletion attempts.",
    );
    expect(terminalizedPayload).toBeDefined();

    const claimPayload = updateSetCalls.find((c) => c.status === "processing");
    expect(claimPayload?.nextAttemptAt).toBeInstanceOf(Date);
    expect(claimPayload?.attempts).toBeDefined();
    const leaseMs = (claimPayload?.nextAttemptAt as Date).getTime() - before;
    expect(leaseMs).toBeGreaterThanOrEqual(4.5 * 60_000);
    expect(leaseMs).toBeLessThanOrEqual(5.5 * 60_000);

    expect(updateSetCalls).toContainEqual(expect.objectContaining({ status: "deleted", lastError: null }));
  });

  it("retries transient DB persistence failure after Cloudinary succeeds without calling destroy again, and propagates persistent DB failure on attempt 5 without entering Cloudinary catch", async () => {
    // Case A: First DB update fails, second succeeds -> deleted with 1 destroy call
    mockDestroyCloudinaryAsset.mockResolvedValueOnce({ result: "ok" });

    const updateSetCallsA: Record<string, unknown>[] = [];
    const dbTransientFail = {
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () =>
                Promise.resolve([
                  { id: 30, providerPublicId: "fazcco/media/transient-db", resourceType: "image", attempts: 4 },
                ]),
            }),
          }),
        }),
      })),
      update: vi
        .fn()
        // 1. terminalize exhausted -> ok
        .mockReturnValueOnce({
          set: (p: Record<string, unknown>) => {
            updateSetCallsA.push(p);
            return { where: () => Promise.resolve([{ affectedRows: 0 }]) };
          },
        })
        // 2. claim -> ok (attempt 5)
        .mockReturnValueOnce({
          set: (p: Record<string, unknown>) => {
            updateSetCallsA.push(p);
            return { where: () => Promise.resolve([{ affectedRows: 1 }]) };
          },
        })
        // 3. mark deleted (attempt 1) -> transient failure
        .mockReturnValueOnce({
          set: (p: Record<string, unknown>) => {
            updateSetCallsA.push(p);
            return { where: () => Promise.reject(new Error("Transient deadlock")) };
          },
        })
        // 4. mark deleted (attempt 2) -> succeeds
        .mockReturnValueOnce({
          set: (p: Record<string, unknown>) => {
            updateSetCallsA.push(p);
            return { where: () => Promise.resolve([{ affectedRows: 1 }]) };
          },
        }),
      insert: vi.fn(() => ({ values: () => Promise.resolve() })),
    } as unknown as FazccoDb;

    const summaryA = await processMediaDeletionQueue({ batchSize: 10 }, dbTransientFail);
    expect(summaryA).toEqual({ claimed: 1, deleted: 1, rescheduled: 0, failed: 0 });
    expect(mockDestroyCloudinaryAsset).toHaveBeenCalledTimes(1);
    expect(updateSetCallsA).not.toContainEqual(expect.objectContaining({ status: "pending" }));
    expect(updateSetCallsA.filter((c) => c.status === "failed")).toHaveLength(1); // only the initial terminalize check (0 affected)

    // Case B: All 3 DB persistence attempts fail on attempt 5 -> propagates error, never marks failed/pending
    vi.clearAllMocks();
    mockDestroyCloudinaryAsset.mockResolvedValueOnce({ result: "ok" });

    const updateSetCallsB: Record<string, unknown>[] = [];
    const dbFailAll = {
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () =>
                Promise.resolve([
                  { id: 31, providerPublicId: "fazcco/media/db-fail", resourceType: "image", attempts: 4 },
                ]),
            }),
          }),
        }),
      })),
      update: vi
        .fn()
        // 1. terminalize exhausted -> ok
        .mockReturnValueOnce({
          set: (p: Record<string, unknown>) => {
            updateSetCallsB.push(p);
            return { where: () => Promise.resolve([{ affectedRows: 0 }]) };
          },
        })
        // 2. claim -> ok
        .mockReturnValueOnce({
          set: (p: Record<string, unknown>) => {
            updateSetCallsB.push(p);
            return { where: () => Promise.resolve([{ affectedRows: 1 }]) };
          },
        })
        // 3, 4, 5. mark deleted -> all 3 fail
        .mockReturnValue({
          set: (p: Record<string, unknown>) => {
            updateSetCallsB.push(p);
            return { where: () => Promise.reject(new Error("DB write lost")) };
          },
        }),
    } as unknown as FazccoDb;

    await expect(processMediaDeletionQueue({ batchSize: 10 }, dbFailAll)).rejects.toThrow("DB write lost");
    expect(mockDestroyCloudinaryAsset).toHaveBeenCalledTimes(1);
    expect(updateSetCallsB.filter((c) => c.status === "deleted")).toHaveLength(3);
    expect(updateSetCallsB).not.toContainEqual(expect.objectContaining({ status: "pending" }));
    // Only the initial expired-exhausted terminalization update had status='failed', NOT Cloudinary catch
    expect(updateSetCallsB.filter((c) => c.status === "failed")).toHaveLength(1);

    const dbFailOnTerminalize = {
      update: vi.fn(() => ({
        set: () => ({
          where: () => Promise.reject(new Error("DB unavailable")),
        }),
      })),
    } as unknown as FazccoDb;

    await expect(processMediaDeletionQueue({ batchSize: 10 }, dbFailOnTerminalize)).rejects.toThrow("DB unavailable");
  });

  it("locks media_assets row with FOR UPDATE during requestMediaAssetDeletion", async () => {
    const forMock = vi.fn().mockResolvedValue([
      {
        id: 55,
        publicId: "01LOCKED",
        provider: "cloudinary",
        providerPublicId: "fazcco/media/locked",
        resourceType: "image",
      },
    ]);

    const db = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          select: vi
            .fn()
            .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => ({ for: forMock }) }) }) })
            .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) })
            .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ count: 1 }]) }) }),
        }),
    } as unknown as FazccoDb;

    await expect(requestMediaAssetDeletion("01LOCKED", ACTOR, db)).rejects.toThrow(ConflictError);
    expect(forMock).toHaveBeenCalledWith("update");
  });
});
