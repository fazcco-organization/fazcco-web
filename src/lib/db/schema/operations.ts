import { char, index, int, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, fkId, pk, publicId, updatedAt, utcDatetime } from "./common";
import { adminUsers } from "./identity";

/** Centralized outbox for Brevo email and WhatsApp order notifications with idempotent event keys. */
export const notifications = mysqlTable(
  "notifications",
  {
    id: pk(),
    publicId: publicId(),
    channel: mysqlEnum("channel", ["email", "whatsapp"]).notNull(),
    eventKey: varchar("event_key", { length: 128 }).notNull(),
    recipient: varchar("recipient", { length: 255 }).notNull(),
    templateName: varchar("template_name", { length: 80 }).notNull(),
    payloadJson: text("payload_json").notNull(),
    status: mysqlEnum("status", ["pending", "sent", "failed"]).notNull().default("pending"),
    attempts: int("attempts", { unsigned: true }).notNull().default(0),
    providerRef: varchar("provider_ref", { length: 128 }),
    lastError: text("last_error"),
    nextAttemptAt: utcDatetime("next_attempt_at").notNull(),
    sentAt: utcDatetime("sent_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_notifications_channel_event_recipient").on(t.channel, t.eventKey, t.recipient),
    index("idx_notifications_status_next_attempt").on(t.status, t.nextAttemptAt),
  ],
);

export const auditLogs = mysqlTable(
  "audit_logs",
  {
    id: pk(),
    actorType: mysqlEnum("actor_type", ["admin", "customer", "system"]).notNull(),
    actorId: varchar("actor_id", { length: 64 }),
    action: varchar("action", { length: 80 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    metadataJson: text("metadata_json"),
    ipHash: char("ip_hash", { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_audit_logs_entity").on(t.entityType, t.entityId),
    index("idx_audit_logs_actor_created").on(t.actorType, t.actorId, t.createdAt),
  ],
);

export const siteSettings = mysqlTable("site_settings", {
  key: varchar("key", { length: 80 }).primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedByAdminId: fkId("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

/** Portable rate-limit buckets stored in MySQL (works on Vercel serverless and Hostinger Node without Redis). */
export const rateLimits = mysqlTable(
  "rate_limits",
  {
    bucketKey: varchar("bucket_key", { length: 128 }).primaryKey(),
    count: int("count", { unsigned: true }).notNull().default(1),
    windowExpiresAt: utcDatetime("window_expires_at").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_rate_limits_expires").on(t.windowExpiresAt)],
);
