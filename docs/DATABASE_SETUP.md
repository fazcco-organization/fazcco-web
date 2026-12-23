# FAZCCO — Database Setup & Migration Guide

This application uses **Drizzle ORM** with **`mysql2`** and is portable between **TiDB Cloud (MySQL-compatible)** and **Hostinger MySQL 8** using one canonical set of `DB_*` environment variables. All timestamps are stored and read in **UTC (`DATETIME(3)`, `timezone: "Z"`)**, all monetary values are **integer paise (`INT UNSIGNED`)**, and public identifiers are **26-character ULIDs (`CHAR(26)`)**.

---

## 1. Current Single-Database Policy (`fazcco-web-db`)

At the current stage of development, FAZCCO uses **one shared TiDB Cloud database (`fazcco-web-db`)**.

Safety rules for this database:
- Never drop, truncate, reset, or overwrite existing tables or data.
- Never run destructive integration tests (`pnpm test:integration`) against `fazcco-web-db` — `assertSafeTestDatabaseUrl()` strictly refuses TiDB Cloud, Hostinger, non-local hosts, and non-`test` database names.
- Review generated SQL in `drizzle/` and confirm the target before running `pnpm db:migrate`.

---

## 2. Transferring TiDB Cloud Values to `.env.local`

TiDB Cloud Console generates connection variables matching our canonical `DB_*` names:

| TiDB Cloud Console Variable | Copy into `.env.local` as | Value / Notes |
|---|---|---|
| `DB_HOST` | `DB_HOST` | Public TiDB Cloud endpoint host (e.g. `gateway01.<region>.prod.aws.tidbcloud.com`) |
| `DB_PORT` | `DB_PORT` | `4000` |
| `DB_USERNAME` | `DB_USERNAME` | Your TiDB Cloud SQL user |
| `DB_PASSWORD` | `DB_PASSWORD` | Your TiDB Cloud password (keep strictly in `.env.local`; never commit or paste in chat) |
| `DB_DATABASE` | `DB_DATABASE` | `fazcco-web-db` |

Additional settings to include in `.env.local` (copied from `.env.example`):

```env
DB_SSL=true
DB_SSL_CA_PATH=
DB_POOL_SIZE=3
DB_CONNECT_TIMEOUT_MS=10000
USE_DEV_FIXTURES=false
```

Notes:
- `src/lib/db/config.ts` enforces `TLSv1.2` with `rejectUnauthorized: true` whenever `DB_SSL=true` or when `DB_HOST` ends with `.tidbcloud.com`.
- Node.js trusts TiDB Cloud's public root CA (`ISRG Root X1`) via the system trust store, so `DB_SSL_CA_PATH` can normally remain empty. Set it only if a custom PEM CA bundle is required.
- Do **not** set both `DB_HOST` and `DATABASE_URL` simultaneously — `buildPoolOptions()` throws an error to prevent conflicting database configurations.
- `withTransaction()` automatically retries TiDB optimistic write conflicts (`errno 8002`, `9007`) and MySQL deadlocks (`1213`, `1205`).

---

## 3. Future Migration to Hostinger MySQL 8

To migrate the application database to Hostinger MySQL 8 later without changing application code:

1. Export schema and data from TiDB Cloud (e.g., `mysqldump --single-transaction --set-gtid-purged=OFF` or TiDB Cloud export) and import into Hostinger MySQL 8.
2. Update only the environment variables in Hostinger hPanel / `.env`:
   ```env
   DB_HOST=<hostinger-mysql-host-or-127.0.0.1>
   DB_PORT=3306
   DB_USERNAME=<hostinger-db-user>
   DB_PASSWORD=<hostinger-db-password>
   DB_DATABASE=<hostinger-db-name>
   DB_SSL=false
   DB_POOL_SIZE=5
   ```
3. Run Next.js as a persistent Node process (`pnpm build && pnpm start`).

---

## 4. Environment Variables Reference

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DB_HOST` | Yes | — | TiDB Cloud or Hostinger MySQL hostname |
| `DB_PORT` | Yes | `4000` (TiDB) / `3306` (MySQL) | TCP port |
| `DB_USERNAME` | Yes | — | Database user |
| `DB_PASSWORD` | Yes | — | Database password |
| `DB_DATABASE` | Yes | — | Database/schema name (`fazcco-web-db`) |
| `DB_SSL` | Recommended | Auto (`true` for TiDB, `false` otherwise) | Enforces TLSv1.2 + certificate verification |
| `DB_SSL_CA_PATH` | No | — | Optional PEM CA bundle path |
| `DB_POOL_SIZE` | No | `3` (serverless) / `5` (Node) | Max `mysql2` pool connections |
| `DB_CONNECT_TIMEOUT_MS` | No | `10000` | Initial TCP/TLS connect timeout |
| `SESSION_COOKIE_NAME` | No | `fazcco_session` | Customer HttpOnly session cookie |
| `ADMIN_SESSION_COOKIE_NAME` | No | `fazcco_admin_session` | Separate Admin HttpOnly session cookie |
| `GUEST_CART_COOKIE_NAME` | No | `fazcco_cart` | Guest cart opaque token cookie |
| `SESSION_TTL_DAYS` | No | `30` | Customer session lifetime |
| `ADMIN_SESSION_TTL_HOURS` | No | `12` | Admin session lifetime |
| `ORDER_RESERVATION_TTL_MINUTES` | No | `20` | Unpaid order inventory reservation TTL |
| `CRON_SECRET` | Yes (for jobs) | — | Bearer token for `POST /api/jobs/*` |

---

## 5. Forward-Only Migration Workflow

1. Edit schema files in `src/lib/db/schema/`.
2. Generate forward-only SQL without touching any database:
   ```powershell
   pnpm db:generate
   ```
3. Review the generated SQL under `drizzle/` (verify zero destructive `DROP` statements and MySQL 8 / TiDB compatibility).
4. Back up the database first, confirm the target, and apply migrations explicitly when approved:
   ```powershell
   pnpm db:migrate
   ```
   `scripts/db-migrate.ts` loads `.env.local` automatically, prints only `host:port/database` and SSL status (never credentials), and runs only unapplied forward migrations tracked in `__drizzle_migrations`.

---

## 6. Testing Strategy Under Single-Database Policy

- **Safe everywhere (no DB required):** `pnpm test` runs all unit tests (config adapter, CSRF, `scrypt`, tokens, RBAC, shipping, coupons, cart totals, order state machine, Zod schemas, ULID, money).
- **Isolated DB integration tests (`pnpm test:integration`):** `src/tests/integration/backend.integration.test.ts` clears all 34 tables before running and therefore **must NOT run against `fazcco-web-db`**. `assertSafeTestDatabaseUrl()` enforces that it only runs if an isolated local disposable `TEST_DATABASE_URL` (containing `"test"` in the DB name) is explicitly provided later.
