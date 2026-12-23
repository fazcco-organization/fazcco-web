import path from "node:path";
import readline from "node:readline";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { buildPoolOptions, hasDatabaseConfig } from "../src/lib/db/config";
import * as schema from "../src/lib/db/schema";
import { bootstrapSuperAdmin } from "./lib/create-admin-core";
import { loadLocalEnv } from "./load-env";

function promptLine(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function promptMaskedPassword(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return Promise.reject(new Error("Interactive terminal (TTY) is required to enter a masked password safely."));
  }

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = "";

    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          // Ctrl+C
          cleanup();
          stdout.write("\n");
          reject(new Error("Cancelled by user."));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write("\b \b");
          }
          continue;
        }
        if (ch >= " ") {
          value += ch;
          stdout.write("*");
        }
      }
    };

    stdin.on("data", onData);
  });
}

async function main() {
  loadLocalEnv(path.resolve(import.meta.dirname, ".."));

  if (!hasDatabaseConfig(process.env)) {
    console.error("Error: DB_HOST and DB_DATABASE (and DB_USERNAME/DB_PASSWORD) must be set in .env.local or the environment.");
    process.exit(1);
  }

  const opts = buildPoolOptions(process.env);
  console.log(`Initial Super Admin Setup -> ${opts.host}:${opts.port}/${opts.database} (SSL: ${opts.ssl ? "enabled" : "disabled"})`);

  const name = await promptLine("Admin full name: ");
  const email = await promptLine("Admin email: ");
  const password = await promptMaskedPassword("Admin password (min 8 chars): ");
  const confirmPassword = await promptMaskedPassword("Confirm password: ");

  const pool = mysql.createPool({ ...opts, connectionLimit: 2 });
  try {
    const db = drizzle(pool, { schema, mode: "default" });
    const created = await bootstrapSuperAdmin({ name, email, password, confirmPassword }, db);
    console.log(`Super admin created: ${created.name} <${created.email}> (publicId: ${created.publicId}, role: ${created.roleSlug})`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Admin creation failed:", err instanceof Error ? err.message : "Unknown error");
  process.exit(1);
});
