import "server-only";
import { and, desc, eq, gte, inArray, like, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLog } from "@/features/admin/audit";
import { destroyCloudinaryAsset, verifyCloudinaryUploadResponse, type VerifyCloudinaryUploadInput } from "@/lib/cloudinary";
import { classifyDbError, getDb, isDuplicateKeyError, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import { auditLogs, categories, mediaAssets, mediaDeletionQueue, productImages } from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, NotFoundError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export const MAX_DELETION_ATTEMPTS = 5;
export const PROCESSING_LEASE_MS = 5 * 60_000; // 5-minute processing lease

export type MediaAssetDto = {
  publicId: string;
  provider: string;
  providerPublicId: string;
  secureUrl: string;
  resourceType: string;
  format: string | null;
  width: number | null;
  height: number | null;
  bytes: number | null;
  altText: string | null;
  productUsageCount: number;
  categoryUsageCount: number;
  isInUse: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type MediaListResult = {
  items: MediaAssetDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type MediaActor = {
  adminPublicId: string;
  ip?: string | null;
};

export type RegisterMediaInput = VerifyCloudinaryUploadInput & {
  altText?: string | null;
};

export type QueueProcessSummary = {
  claimed: number;
  deleted: number;
  rescheduled: number;
  failed: number;
};

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

function isForeignKeyConstraintError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: string; errno?: number }).code;
  const errno = (err as { errno?: number }).errno;
  return code === "ER_ROW_IS_REFERENCED_2" || code === "ER_ROW_IS_REFERENCED" || errno === 1451 || errno === 1217;
}

function getAffectedRows(result: unknown): number {
  if (Array.isArray(result) && result[0] && typeof result[0] === "object") {
    return Number((result[0] as { affectedRows?: number }).affectedRows ?? 0);
  }
  if (result && typeof result === "object" && "affectedRows" in result) {
    return Number((result as { affectedRows?: number }).affectedRows ?? 0);
  }
  return 0;
}

async function loadUsageCounts(
  assetIds: number[],
  db: DbExecutor,
): Promise<{ productMap: Map<number, number>; categoryMap: Map<number, number> }> {
  const productMap = new Map<number, number>();
  const categoryMap = new Map<number, number>();
  if (assetIds.length === 0) return { productMap, categoryMap };

  const [prodRows, catRows] = await Promise.all([
    db
      .select({
        assetId: productImages.assetId,
        count: sql<number>`COUNT(*)`,
      })
      .from(productImages)
      .where(inArray(productImages.assetId, assetIds))
      .groupBy(productImages.assetId),
    db
      .select({
        assetId: categories.imageAssetId,
        count: sql<number>`COUNT(*)`,
      })
      .from(categories)
      .where(inArray(categories.imageAssetId, assetIds))
      .groupBy(categories.imageAssetId),
  ]);

  for (const r of prodRows) {
    productMap.set(r.assetId, Number(r.count));
  }
  for (const r of catRows) {
    if (r.assetId !== null) {
      categoryMap.set(r.assetId, Number(r.count));
    }
  }
  return { productMap, categoryMap };
}

function toDto(
  row: typeof mediaAssets.$inferSelect,
  productUsageCount: number,
  categoryUsageCount: number,
): MediaAssetDto {
  return {
    publicId: row.publicId,
    provider: row.provider,
    providerPublicId: row.providerPublicId,
    secureUrl: row.secureUrl,
    resourceType: row.resourceType,
    format: row.format,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    altText: row.altText,
    productUsageCount,
    categoryUsageCount,
    isInUse: productUsageCount + categoryUsageCount > 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listMediaAssets(
  opts: { q?: string; format?: string; page?: number; pageSize?: number } = {},
  db: FazccoDb = getDb(),
): Promise<MediaListResult> {
  try {
    const pageSize = Math.max(1, Math.min(100, opts.pageSize ?? 24));
    const page = Math.max(1, opts.page ?? 1);
    const offset = (page - 1) * pageSize;

    const conditions: SQL[] = [];
    if (opts.format && opts.format !== "all") {
      conditions.push(eq(mediaAssets.format, opts.format.toLowerCase()));
    }
    if (opts.q?.trim()) {
      const pattern = `%${escapeLike(opts.q.trim())}%`;
      const qCond = or(
        like(mediaAssets.providerPublicId, pattern),
        like(mediaAssets.altText, pattern),
        like(mediaAssets.publicId, pattern),
      );
      if (qCond) conditions.push(qCond);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, rows] = await Promise.all([
      db.select({ count: sql<number>`COUNT(*)` }).from(mediaAssets).where(whereClause),
      db
        .select()
        .from(mediaAssets)
        .where(whereClause)
        .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.id))
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const { productMap, categoryMap } = await loadUsageCounts(
      rows.map((r) => r.id),
      db,
    );

    const items = rows.map((row) =>
      toDto(row, productMap.get(row.id) ?? 0, categoryMap.get(row.id) ?? 0),
    );

    return { items, total, page, pageSize, totalPages };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Media library is temporarily unavailable.");
    }
    throw err;
  }
}

export async function getMediaAssetByPublicId(publicId: string, db: FazccoDb = getDb()): Promise<MediaAssetDto> {
  try {
    const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.publicId, publicId)).limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundError("Media asset not found.");

    const { productMap, categoryMap } = await loadUsageCounts([row.id], db);
    return toDto(row, productMap.get(row.id) ?? 0, categoryMap.get(row.id) ?? 0);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Media library is temporarily unavailable.");
    }
    throw err;
  }
}

export async function registerMediaAsset(
  input: RegisterMediaInput,
  actor: MediaActor,
  db: FazccoDb = getDb(),
): Promise<MediaAssetDto> {
  const verified = verifyCloudinaryUploadResponse(input);
  const publicId = ulid();

  try {
    await db.insert(mediaAssets).values({
      publicId,
      provider: "cloudinary",
      providerPublicId: verified.providerPublicId,
      secureUrl: verified.secureUrl,
      resourceType: verified.resourceType,
      format: verified.format,
      width: verified.width,
      height: verified.height,
      bytes: verified.bytes,
      altText: input.altText ?? null,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("This Cloudinary asset is already registered.");
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Media library is temporarily unavailable.");
    }
    throw err;
  }

  await recordAdminAuditLog(
    {
      adminPublicId: actor.adminPublicId,
      action: "media.register",
      entityType: "media_asset",
      entityId: publicId,
      metadata: {
        provider: "cloudinary",
        providerPublicId: verified.providerPublicId,
        format: verified.format,
        bytes: verified.bytes,
        width: verified.width,
        height: verified.height,
      },
      ip: actor.ip,
    },
    db,
  );

  return getMediaAssetByPublicId(publicId, db);
}

export async function updateMediaAssetMetadata(
  publicId: string,
  input: { altText: string | null },
  actor: MediaActor,
  db: FazccoDb = getDb(),
): Promise<MediaAssetDto> {
  try {
    const existingRows = await db.select().from(mediaAssets).where(eq(mediaAssets.publicId, publicId)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new NotFoundError("Media asset not found.");

    await db
      .update(mediaAssets)
      .set({ altText: input.altText })
      .where(eq(mediaAssets.id, existing.id));

    await recordAdminAuditLog(
      {
        adminPublicId: actor.adminPublicId,
        action: "media.update",
        entityType: "media_asset",
        entityId: publicId,
        metadata: { altText: input.altText },
        ip: actor.ip,
      },
      db,
    );

    return getMediaAssetByPublicId(publicId, db);
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Media library is temporarily unavailable.");
    }
    throw err;
  }
}

function computeNextRetryAt(attempts: number): Date {
  const backoffMinutes = Math.min(60, Math.pow(2, attempts));
  return new Date(Date.now() + backoffMinutes * 60_000);
}

const DB_PERSIST_MAX_ATTEMPTS = 3;

async function markQueueItemDeleted(id: number, db: FazccoDb): Promise<void> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      await db
        .update(mediaDeletionQueue)
        .set({ status: "deleted", lastError: null })
        .where(eq(mediaDeletionQueue.id, id));
      return;
    } catch (err) {
      if (attempt >= DB_PERSIST_MAX_ATTEMPTS) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
}

async function processClaimedQueueItem(
  item: { id: number; providerPublicId: string; resourceType: string; attempts: number },
  db: FazccoDb,
): Promise<"deleted" | "rescheduled" | "failed"> {
  try {
    await destroyCloudinaryAsset(item.providerPublicId, item.resourceType);
  } catch (err) {
    const isExhausted = item.attempts >= MAX_DELETION_ATTEMPTS;
    const safeError = (err instanceof Error ? err.message : "Cloudinary deletion failed").slice(0, 500);

    await db
      .update(mediaDeletionQueue)
      .set({
        status: isExhausted ? "failed" : "pending",
        lastError: safeError,
        nextAttemptAt: computeNextRetryAt(item.attempts),
      })
      .where(eq(mediaDeletionQueue.id, item.id));

    return isExhausted ? "failed" : "rescheduled";
  }

  // Cloudinary deletion succeeded (or asset was already absent).
  // Persist the DB result outside the Cloudinary catch block with bounded transient retries.
  // If all DB attempts fail, the error propagates, leaving status='processing' and lease intact.
  await markQueueItemDeleted(item.id, db);

  try {
    await db.insert(auditLogs).values({
      actorType: "system",
      actorId: null,
      action: "media.remote_deleted",
      entityType: "media_deletion_queue",
      entityId: String(item.id),
      metadataJson: JSON.stringify({ provider: "cloudinary", providerPublicId: item.providerPublicId }),
    });
  } catch {
    // Never fail deletion reconciliation on audit-log error
  }
  return "deleted";
}

async function claimQueueItem(id: number, db: FazccoDb, now: Date = new Date()): Promise<boolean> {
  const leaseExpiresAt = new Date(now.getTime() + PROCESSING_LEASE_MS);
  const claimRes = await db
    .update(mediaDeletionQueue)
    .set({
      status: "processing",
      attempts: sql`${mediaDeletionQueue.attempts} + 1`,
      nextAttemptAt: leaseExpiresAt,
    })
    .where(
      and(
        eq(mediaDeletionQueue.id, id),
        or(eq(mediaDeletionQueue.status, "pending"), eq(mediaDeletionQueue.status, "processing")),
        lt(mediaDeletionQueue.attempts, MAX_DELETION_ATTEMPTS),
        lte(mediaDeletionQueue.nextAttemptAt, now),
      ),
    );
  return getAffectedRows(claimRes) === 1;
}

export async function requestMediaAssetDeletion(
  publicId: string,
  actor: MediaActor,
  db: FazccoDb = getDb(),
): Promise<{ deleted: true; publicId: string; remoteStatus: "deleted" | "pending_retry" }> {
  let queuedItem: { id: number; providerPublicId: string; resourceType: string } | null = null;

  try {
    queuedItem = await withTransaction(async (tx) => {
      const existingQuery = tx
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.publicId, publicId))
        .limit(1);
      const existingRows = await (typeof existingQuery.for === "function" ? existingQuery.for("update") : existingQuery);
      const existing = existingRows[0];
      if (!existing) throw new NotFoundError("Media asset not found.");

      const [prodRefs, catRefs] = await Promise.all([
        tx
          .select({ count: sql<number>`COUNT(*)` })
          .from(productImages)
          .where(eq(productImages.assetId, existing.id)),
        tx
          .select({ count: sql<number>`COUNT(*)` })
          .from(categories)
          .where(eq(categories.imageAssetId, existing.id)),
      ]);

      const totalRefs = Number(prodRefs[0]?.count ?? 0) + Number(catRefs[0]?.count ?? 0);
      if (totalRefs > 0) {
        throw new ConflictError(
          "This media asset cannot be deleted because it is currently assigned to one or more products or categories.",
        );
      }

      await tx.delete(mediaAssets).where(eq(mediaAssets.id, existing.id));

      const inserted = await tx
        .insert(mediaDeletionQueue)
        .values({
          provider: existing.provider,
          providerPublicId: existing.providerPublicId,
          resourceType: existing.resourceType,
          status: "pending",
          attempts: 0,
          nextAttemptAt: new Date(),
        })
        .$returningId();

      const queueId = inserted[0]?.id ?? 0;

      await recordAdminAuditLog(
        {
          adminPublicId: actor.adminPublicId,
          action: "media.delete_requested",
          entityType: "media_asset",
          entityId: publicId,
          metadata: {
            provider: existing.provider,
            providerPublicId: existing.providerPublicId,
            queueId,
          },
          ip: actor.ip,
        },
        tx as unknown as FazccoDb,
      );

      return {
        id: queueId,
        providerPublicId: existing.providerPublicId,
        resourceType: existing.resourceType,
      };
    }, db);
  } catch (err) {
    if (isForeignKeyConstraintError(err)) {
      throw new ConflictError(
        "This media asset cannot be deleted because it is currently assigned to one or more products or categories.",
      );
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Media library is temporarily unavailable.");
    }
    throw err;
  }

  // Opportunistic immediate remote deletion after transaction commits.
  // If this fails or crashes, the item remains safely in media_deletion_queue for the cron worker.
  if (queuedItem && queuedItem.id > 0) {
    try {
      const claimed = await claimQueueItem(queuedItem.id, db);
      if (claimed) {
        const outcome = await processClaimedQueueItem(
          {
            id: queuedItem.id,
            providerPublicId: queuedItem.providerPublicId,
            resourceType: queuedItem.resourceType,
            attempts: 1,
          },
          db,
        );
        return {
          deleted: true,
          publicId,
          remoteStatus: outcome === "deleted" ? "deleted" : "pending_retry",
        };
      }
    } catch {
      // Queue record is already persisted; cron worker will retry.
    }
  }

  return { deleted: true, publicId, remoteStatus: "pending_retry" };
}

export async function processMediaDeletionQueue(
  opts: { batchSize?: number } = {},
  db: FazccoDb = getDb(),
): Promise<QueueProcessSummary> {
  const batchSize = Math.max(1, Math.min(50, opts.batchSize ?? 10));
  const now = new Date();

  const expiredExhaustedRes = await db
    .update(mediaDeletionQueue)
    .set({
      status: "failed",
      lastError: "Processing lease expired after maximum deletion attempts.",
    })
    .where(
      and(
        eq(mediaDeletionQueue.status, "processing"),
        gte(mediaDeletionQueue.attempts, MAX_DELETION_ATTEMPTS),
        lte(mediaDeletionQueue.nextAttemptAt, now),
      ),
    );

  const candidates = await db
    .select()
    .from(mediaDeletionQueue)
    .where(
      and(
        or(eq(mediaDeletionQueue.status, "pending"), eq(mediaDeletionQueue.status, "processing")),
        lt(mediaDeletionQueue.attempts, MAX_DELETION_ATTEMPTS),
        lte(mediaDeletionQueue.nextAttemptAt, now),
      ),
    )
    .orderBy(mediaDeletionQueue.nextAttemptAt, mediaDeletionQueue.id)
    .limit(batchSize);

  const summary: QueueProcessSummary = {
    claimed: 0,
    deleted: 0,
    rescheduled: 0,
    failed: getAffectedRows(expiredExhaustedRes),
  };

  for (const item of candidates) {
    if (item.attempts >= MAX_DELETION_ATTEMPTS) continue;

    const claimed = await claimQueueItem(item.id, db, now);
    if (!claimed) {
      continue;
    }

    summary.claimed += 1;
    const outcome = await processClaimedQueueItem(
      {
        id: item.id,
        providerPublicId: item.providerPublicId,
        resourceType: item.resourceType,
        attempts: item.attempts + 1,
      },
      db,
    );

    if (outcome === "deleted") summary.deleted += 1;
    else if (outcome === "rescheduled") summary.rescheduled += 1;
    else summary.failed += 1;
  }

  return summary;
}
