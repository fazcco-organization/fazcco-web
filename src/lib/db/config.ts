import fs from "node:fs";
import type { PoolOptions } from "mysql2/promise";

export type DbEnvInput = {
  DB_HOST?: string;
  DB_PORT?: number | string;
  DB_USERNAME?: string;
  DB_PASSWORD?: string;
  DB_DATABASE?: string;
  DB_SSL?: string;
  DB_SSL_CA_PATH?: string;
  DB_POOL_SIZE?: number | string;
  DB_QUEUE_LIMIT?: number | string;
  DB_CONNECT_TIMEOUT_MS?: number | string;
  /** Optional fallback URI when DB_HOST is not set (used by isolated test/CLI helpers). Must not be combined with DB_HOST. */
  DATABASE_URL?: string;
  VERCEL?: string;
  AWS_LAMBDA_FUNCTION_NAME?: string;
  [key: string]: string | number | undefined;
};

function parsePositiveInt(value: number | string | undefined, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.floor(value);
  if (typeof value === "string" && value.trim()) {
    const n = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}

export function hasDatabaseConfig(env: DbEnvInput = process.env): boolean {
  const hasDiscrete = Boolean(env.DB_HOST?.trim() && env.DB_DATABASE?.trim());
  const hasUrl = Boolean(env.DATABASE_URL?.trim());
  return hasDiscrete || hasUrl;
}

function isServerlessRuntime(env: DbEnvInput): boolean {
  return Boolean(env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME);
}

/**
 * Builds mysql2 pool options from the canonical DB_* environment variables (TiDB Cloud format),
 * supporting both TiDB Cloud (port 4000, TLSv1.2 with certificate verification) and
 * Hostinger MySQL 8 (port 3306, configurable TLS). All timestamps are stored/read in UTC.
 */
export function buildPoolOptions(env: DbEnvInput = process.env): PoolOptions {
  const hasHost = Boolean(env.DB_HOST?.trim());
  const hasUrl = Boolean(env.DATABASE_URL?.trim());

  if (hasHost && hasUrl) {
    throw new Error("Conflicting database configuration: set either DB_HOST/DB_* variables or DATABASE_URL, not both.");
  }

  const serverless = isServerlessRuntime(env);
  const defaultPoolSize = serverless ? 3 : 5;
  const rawPoolSize = parsePositiveInt(env.DB_POOL_SIZE, defaultPoolSize);
  const connectionLimit = Math.max(1, Math.min(50, rawPoolSize));
  const defaultQueueLimit = serverless ? 10 : 20;
  const queueLimit = Math.max(1, Math.min(100, parsePositiveInt(env.DB_QUEUE_LIMIT, defaultQueueLimit)));
  const connectTimeout = parsePositiveInt(env.DB_CONNECT_TIMEOUT_MS, 10_000);

  let host = env.DB_HOST?.trim() || "";
  let port = parsePositiveInt(env.DB_PORT, 3306);
  let user = env.DB_USERNAME?.trim() || "";
  let password = env.DB_PASSWORD ?? "";
  let database = env.DB_DATABASE?.trim() || "";
  let urlSslParam: string | null = null;

  if (hasUrl && env.DATABASE_URL) {
    const parsed = new URL(env.DATABASE_URL.trim());
    if (parsed.protocol !== "mysql:" && parsed.protocol !== "mysql2:") {
      throw new Error("DATABASE_URL must use mysql:// protocol.");
    }
    host = parsed.hostname;
    port = parsed.port ? Number.parseInt(parsed.port, 10) : 3306;
    user = decodeURIComponent(parsed.username);
    password = decodeURIComponent(parsed.password);
    database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    urlSslParam = parsed.searchParams.get("ssl") ?? parsed.searchParams.get("sslmode");
  }

  if (!host || !database) {
    throw new Error("Database configuration is incomplete (DB_HOST and DB_DATABASE are required).");
  }

  const sslFlag = (env.DB_SSL ?? urlSslParam ?? "").trim().toLowerCase();
  const isTiDbHost = host.toLowerCase().endsWith(".tidbcloud.com");
  const enableSsl = sslFlag === "true" || sslFlag === "require" || sslFlag === "verify_identity" || (sslFlag === "" && isTiDbHost);

  const ssl: PoolOptions["ssl"] = enableSsl
    ? {
        minVersion: "TLSv1.2",
        rejectUnauthorized: true,
        ...(env.DB_SSL_CA_PATH?.trim() ? { ca: fs.readFileSync(env.DB_SSL_CA_PATH.trim(), "utf8") } : {}),
      }
    : undefined;

  return {
    host,
    port,
    user,
    password,
    database,
    ssl,
    timezone: "Z",
    charset: "utf8mb4",
    dateStrings: false,
    supportBigNumbers: true,
    decimalNumbers: true,
    waitForConnections: true,
    connectionLimit,
    queueLimit,
    maxIdle: Math.min(connectionLimit, serverless ? 2 : 3),
    idleTimeout: serverless ? 30_000 : 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    connectTimeout,
  };
}

/** Builds Drizzle-Kit compatible connection credentials from canonical DB_* env vars without hardcoding secrets. */
export function buildDrizzleCredentials(env: DbEnvInput = process.env): {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl?: { minVersion?: string; rejectUnauthorized?: boolean; ca?: string };
} | null {
  if (!hasDatabaseConfig(env)) return null;
  const opts = buildPoolOptions(env);
  return {
    host: opts.host ?? "",
    port: opts.port ?? 3306,
    user: opts.user ?? "",
    password: opts.password ?? "",
    database: opts.database ?? "",
    ...(opts.ssl && typeof opts.ssl === "object"
      ? {
          ssl: {
            minVersion: opts.ssl.minVersion,
            rejectUnauthorized: opts.ssl.rejectUnauthorized,
            ...(typeof opts.ssl.ca === "string" ? { ca: opts.ssl.ca } : {}),
          },
        }
      : {}),
  };
}

const LOCAL_TEST_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const FORBIDDEN_HOST_FRAGMENTS = ["tidbcloud.com", "hostinger", "hstgr.io", "amazonaws.com", "planetscale", "rds."];

/**
 * Safety guard for destructive integration tests: refuses TiDB Cloud, Hostinger, non-local hosts,
 * and non-test database names (such as `fazcco-web-db`) so shared/live data can never be modified.
 */
export function assertSafeTestDatabaseUrl(rawUrl: string | undefined): URL {
  if (!rawUrl?.trim()) {
    throw new Error("TEST_DATABASE_URL is not set.");
  }
  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, "")).toLowerCase();

  if (FORBIDDEN_HOST_FRAGMENTS.some((frag) => host.includes(frag))) {
    throw new Error(`Refusing to run tests against cloud/hosted database host "${host}".`);
  }
  if (!LOCAL_TEST_HOSTS.has(host)) {
    throw new Error(`Refusing to run tests against non-local host "${host}". Use localhost or 127.0.0.1.`);
  }
  if (!dbName || !dbName.includes("test")) {
    throw new Error(`Refusing to run tests against database "${dbName || "(empty)"}". Database name must contain "test" (e.g. fazcco_test).`);
  }
  return parsed;
}
