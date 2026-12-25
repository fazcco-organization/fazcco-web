import "server-only";
import { getDb, type DbExecutor, type DbTransaction } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { hashIp } from "@/lib/auth/tokens";

export type AdminAuditInput = {
  adminPublicId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

/**
 * Records an admin action in `audit_logs`.
 * Never pass passwords, password hashes, or raw session tokens in `metadata`.
 */
export async function recordAdminAuditLog(input: AdminAuditInput, db: DbExecutor = getDb()): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorType: "admin",
      actorId: input.adminPublicId,
      action: input.action.slice(0, 80),
      entityType: input.entityType.slice(0, 64),
      entityId: input.entityId?.slice(0, 64) ?? null,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      ipHash: hashIp(input.ip),
    });
  } catch (err) {
    // Audit logging should not mask the primary auth response if transient logging fails
    console.error("[admin-audit] failed to record audit log:", err instanceof Error ? err.message : "unknown error");
  }
}

/**
 * Records an admin audit log inside an active database transaction.
 * Does NOT swallow errors so any audit failure aborts and rolls back the transaction.
 */
export async function recordAdminAuditLogInTx(tx: DbTransaction, input: AdminAuditInput): Promise<void> {
  await tx.insert(auditLogs).values({
    actorType: "admin",
    actorId: input.adminPublicId,
    action: input.action.slice(0, 80),
    entityType: input.entityType.slice(0, 64),
    entityId: input.entityId?.slice(0, 64) ?? null,
    metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
    ipHash: hashIp(input.ip),
  });
}
