import "server-only";
import { drizzle } from "drizzle-orm/mysql2";
import mysql, { type Pool } from "mysql2/promise";
import { DatabaseUnavailableError } from "@/lib/errors";
import { buildPoolOptions, hasDatabaseConfig } from "./config";
import * as schema from "./schema";
import { extractDriverError, isDuplicateKeyError, runWithTransaction, type DbExecutor, type DbTransaction, type FazccoDb } from "./tx";

export { isDuplicateKeyError, type DbExecutor, type DbTransaction, type FazccoDb };

const globalForDb = globalThis as typeof globalThis & {
  __fazccoPool?: Pool;
  __fazccoDb?: FazccoDb;
};

export function isDatabaseConfigured(): boolean {
  return hasDatabaseConfig(process.env);
}

/**
 * Lazy, server-only Drizzle + mysql2 pool singleton.
 * Never opens a connection at module import time or during static builds.
 */
export function getDb(): FazccoDb {
  if (globalForDb.__fazccoDb) return globalForDb.__fazccoDb;
  if (!isDatabaseConfigured()) {
    throw new DatabaseUnavailableError("Database is not configured.");
  }
  const pool = mysql.createPool(buildPoolOptions(process.env));
  const db = drizzle(pool, { schema, mode: "default" });
  globalForDb.__fazccoPool = pool;
  globalForDb.__fazccoDb = db;
  return db;
}

/** Creates an isolated Drizzle instance (used by migrations and integration tests). */
export function createDbFromUrl(databaseUrl: string, overrides?: { ssl?: "true" | "false"; poolSize?: number }): { db: FazccoDb; pool: Pool } {
  const pool = mysql.createPool(
    buildPoolOptions({
      DATABASE_URL: databaseUrl,
      DB_SSL: overrides?.ssl,
      DB_POOL_SIZE: overrides?.poolSize ?? 5,
    }),
  );
  return { db: drizzle(pool, { schema, mode: "default" }), pool };
}

export async function closeDb(): Promise<void> {
  const pool = globalForDb.__fazccoPool;
  globalForDb.__fazccoPool = undefined;
  globalForDb.__fazccoDb = undefined;
  if (pool) await pool.end();
}

const CONNECTION_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ECONNRESET",
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "ER_ACCESS_DENIED_ERROR",
  "ER_BAD_DB_ERROR",
]);

export function classifyDbError(err: unknown): "unavailable" | "error" {
  if (err instanceof DatabaseUnavailableError) return "unavailable";
  const { code } = extractDriverError(err);
  if (code && CONNECTION_ERROR_CODES.has(code)) return "unavailable";
  return "error";
}

/**
 * Runs a DB transaction with bounded retry on MySQL deadlocks and TiDB optimistic write conflicts.
 */
export async function withTransaction<T>(fn: (tx: DbTransaction) => Promise<T>, db: FazccoDb = getDb(), maxAttempts = 3): Promise<T> {
  return runWithTransaction(db, fn, maxAttempts);
}
