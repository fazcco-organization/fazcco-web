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

/**
 * Transient connection, pool-queue, and network/DNS failures that warrant HTTP 503 retryable responses.
 * Permanent credential/configuration errors (e.g. ER_ACCESS_DENIED_ERROR, ER_BAD_DB_ERROR, ENOTFOUND)
 * are intentionally excluded so misconfiguration surfaces as an operational error rather than temporary unavailability.
 */
const TRANSIENT_CONNECTION_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ECONNRESET",
  "EAI_AGAIN",
  "EPIPE",
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "ER_CON_COUNT_ERROR",
  "ER_USER_LIMIT_REACHED",
  "ER_TOO_MANY_USER_CONNECTIONS",
  "POOL_CLOSED",
  "POOL_ENQUEUELIMIT",
]);

const TRANSIENT_CONNECTION_ERROR_ERRNOS = new Set([
  1040, // ER_CON_COUNT_ERROR
  1203, // ER_TOO_MANY_USER_CONNECTIONS
  1226, // ER_USER_LIMIT_REACHED
]);

const PERMANENT_CONFIG_ERROR_CODES = new Set([
  "ER_ACCESS_DENIED_ERROR",
  "ER_BAD_DB_ERROR",
  "ENOTFOUND",
]);

const PERMANENT_CONFIG_ERROR_ERRNOS = new Set([
  1045, // ER_ACCESS_DENIED_ERROR
  1049, // ER_BAD_DB_ERROR
]);

const CONNECTION_ERROR_MESSAGES = ["Queue limit reached", "Pool is closed"];

function hasConnectionErrorMessage(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { message?: unknown; cause?: unknown };
  if (typeof rec.message === "string" && CONNECTION_ERROR_MESSAGES.some((m) => (rec.message as string).includes(m))) {
    return true;
  }
  if (rec.cause && typeof rec.cause === "object") {
    const causeMsg = (rec.cause as { message?: unknown }).message;
    if (typeof causeMsg === "string" && CONNECTION_ERROR_MESSAGES.some((m) => causeMsg.includes(m))) {
      return true;
    }
  }
  return false;
}

export type DbErrorCategory = "unavailable" | "config_error" | "error";

export function classifyDbErrorCategory(err: unknown): DbErrorCategory {
  if (err instanceof DatabaseUnavailableError) return "unavailable";
  const { code, errno } = extractDriverError(err);
  if (code && PERMANENT_CONFIG_ERROR_CODES.has(code)) return "config_error";
  if (errno !== undefined && PERMANENT_CONFIG_ERROR_ERRNOS.has(errno)) return "config_error";
  if (code && TRANSIENT_CONNECTION_ERROR_CODES.has(code)) return "unavailable";
  if (errno !== undefined && TRANSIENT_CONNECTION_ERROR_ERRNOS.has(errno)) return "unavailable";
  if (hasConnectionErrorMessage(err)) return "unavailable";
  return "error";
}

export function classifyDbError(err: unknown): "unavailable" | "error" {
  return classifyDbErrorCategory(err) === "unavailable" ? "unavailable" : "error";
}

/**
 * Runs a DB transaction with bounded retry on MySQL deadlocks and TiDB optimistic write conflicts.
 */
export async function withTransaction<T>(fn: (tx: DbTransaction) => Promise<T>, db: FazccoDb = getDb(), maxAttempts = 3): Promise<T> {
  return runWithTransaction(db, fn, maxAttempts);
}
