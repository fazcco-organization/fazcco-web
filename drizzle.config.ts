import { defineConfig } from "drizzle-kit";
import { loadLocalEnv } from "./scripts/load-env";
import { buildDrizzleCredentials } from "./src/lib/db/config";

loadLocalEnv(process.cwd());

const credentials = buildDrizzleCredentials(process.env);

export default defineConfig({
  dialect: "mysql",
  schema: "./src/lib/db/schema/index.ts",
  out: "./drizzle",
  verbose: true,
  strict: true,
  ...(credentials ? { dbCredentials: credentials } : {}),
});
