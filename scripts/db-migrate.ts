import path from "node:path";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";
import { buildPoolOptions, hasDatabaseConfig } from "../src/lib/db/config";
import { loadLocalEnv } from "./load-env";

async function main() {
  loadLocalEnv(path.resolve(import.meta.dirname, ".."));

  if (!hasDatabaseConfig(process.env)) {
    console.error("Error: DB_HOST and DB_DATABASE (and DB_USERNAME/DB_PASSWORD) must be set in .env.local or the environment.");
    process.exit(1);
  }

  const opts = buildPoolOptions(process.env);
  console.log(`Applying forward-only migrations to ${opts.host}:${opts.port}/${opts.database} (SSL: ${opts.ssl ? "enabled" : "disabled"})...`);

  const pool = mysql.createPool({ ...opts, connectionLimit: 1 });
  try {
    const db = drizzle(pool);
    const migrationsFolder = path.resolve(import.meta.dirname, "../drizzle");
    await migrate(db, { migrationsFolder });
    console.log("Migrations applied successfully.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
