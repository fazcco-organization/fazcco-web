import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "./schema";

export type FazccoDb = MySql2Database<typeof schema>;
export type DbTransaction = Parameters<Parameters<FazccoDb["transaction"]>[0]>[0];
export type DbExecutor = FazccoDb | DbTransaction;

const RETRYABLE_MYSQL_ERRNOS = new Set([
  1213, // ER_LOCK_DEADLOCK
  1205, // ER_LOCK_WAIT_TIMEOUT
  8002, // TiDB write conflict
  9007, // TiDB write conflict / txn retryable
]);

export function extractDriverError(err: unknown): { code?: string; errno?: number } {
  if (!err || typeof err !== "object") return {};
  const rec = err as { code?: string; errno?: number; cause?: unknown };
  if (rec.code || rec.errno) return { code: rec.code, errno: rec.errno };
  if (rec.cause && typeof rec.cause === "object") {
    const c = rec.cause as { code?: string; errno?: number };
    return { code: c.code, errno: c.errno };
  }
  return {};
}

export function isDuplicateKeyError(err: unknown): boolean {
  const { code, errno } = extractDriverError(err);
  return errno === 1062 || code === "ER_DUP_ENTRY";
}

/**
 * Runs a DB transaction with bounded retry on MySQL deadlocks and TiDB optimistic write conflicts.
 */
export async function runWithTransaction<T>(db: FazccoDb, fn: (tx: DbTransaction) => Promise<T>, maxAttempts = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      return await db.transaction(fn);
    } catch (err) {
      const { errno } = extractDriverError(err);
      if (attempt < maxAttempts && errno !== undefined && RETRYABLE_MYSQL_ERRNOS.has(errno)) {
        await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
        continue;
      }
      throw err;
    }
  }
}
