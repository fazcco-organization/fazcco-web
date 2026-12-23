import { index, int, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, pk, publicId, updatedAt, utcDatetime } from "./common";

/** Metadata-only references to Cloudinary (or other object storage) assets. Never stores binary blobs. */
export const mediaAssets = mysqlTable(
  "media_assets",
  {
    id: pk(),
    publicId: publicId(),
    provider: varchar("provider", { length: 32 }).notNull().default("cloudinary"),
    providerPublicId: varchar("provider_public_id", { length: 255 }).notNull(),
    secureUrl: varchar("secure_url", { length: 512 }).notNull(),
    resourceType: varchar("resource_type", { length: 32 }).notNull().default("image"),
    format: varchar("format", { length: 16 }),
    width: int("width", { unsigned: true }),
    height: int("height", { unsigned: true }),
    bytes: int("bytes", { unsigned: true }),
    altText: varchar("alt_text", { length: 255 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_media_assets_provider_public_id").on(t.provider, t.providerPublicId)],
);

/** Tracks remote asset deletions so failed Cloudinary deletes are retried and never orphaned. */
export const mediaDeletionQueue = mysqlTable(
  "media_deletion_queue",
  {
    id: pk(),
    provider: varchar("provider", { length: 32 }).notNull().default("cloudinary"),
    providerPublicId: varchar("provider_public_id", { length: 255 }).notNull(),
    resourceType: varchar("resource_type", { length: 32 }).notNull().default("image"),
    status: mysqlEnum("status", ["pending", "processing", "deleted", "failed"]).notNull().default("pending"),
    attempts: int("attempts", { unsigned: true }).notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: utcDatetime("next_attempt_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_media_deletion_queue_status_next").on(t.status, t.nextAttemptAt),
    index("idx_media_deletion_queue_provider_id").on(t.providerPublicId),
  ],
);
