import path from "node:path";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { buildPoolOptions, hasDatabaseConfig } from "../../src/lib/db/config";
import * as schema from "../../src/lib/db/schema";
import { loadLocalEnv } from "../load-env";
import { seedSystem } from "./01-system";
import { seedCategories } from "./02-categories";
import { seedCmsPages } from "./03-cms-pages";
import { seedSiteCms } from "./04-site-cms";

/**
 * Orchestrates ONLY the approved Phase 2.5 idempotent seeds:
 *   1. System RBAC roles, role permissions, and confirmed `store_profile` site setting.
 *   2. Approved design categories (`daily-essentials`, `treatments`).
 *
 * Intentionally does NOT seed products, inventory, shipping rules, coupons, or admin accounts.
 */
async function main() {
  loadLocalEnv(path.resolve(import.meta.dirname, "../.."));

  if (!hasDatabaseConfig(process.env)) {
    console.error("Error: DB_HOST and DB_DATABASE (and DB_USERNAME/DB_PASSWORD) must be set before running seeds.");
    process.exit(1);
  }

  const opts = buildPoolOptions(process.env);
  console.log(`Running idempotent system & category seeds on ${opts.host}:${opts.port}/${opts.database} (SSL: ${opts.ssl ? "enabled" : "disabled"})...`);

  const pool = mysql.createPool({ ...opts, connectionLimit: 2 });
  try {
    const db = drizzle(pool, { schema, mode: "default" });
    const systemSummary = await seedSystem(db);
    const categorySummary = await seedCategories(db);
    const cmsSummary = await seedCmsPages(db);
    const siteCmsSummary = await seedSiteCms(db);

    console.log("Seed completed successfully (existing records preserved):");
    console.log(
      JSON.stringify(
        { system: systemSummary, categories: categorySummary, cms: cmsSummary, siteCms: siteCmsSummary },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err instanceof Error ? err.message : "Unknown error");
  process.exit(1);
});
