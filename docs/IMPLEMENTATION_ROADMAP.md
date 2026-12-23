# FAZCCO — Implementation Roadmap

Legend: ✅ done · 🟡 partial · ⬜ planned · ⛔ blocked

| Phase | Item | Status | Notes |
|---|---|---|---|
| 0 | Inspect project, write architecture & design docs | ✅ | 5 docs created under `docs/` |
| 0 | Owner approval to convert Vite scaffold to Next.js in place | ✅ | Approved |
| 1 | Preserve original Vite/Figma Make files in `design-reference/` (verified) & `git init` | ✅ | 36 files hash-verified; Phase 1 committed on `main` (`a7f960c`) |
| 1 | Next.js 16 (App Router) + TS strict + Tailwind CSS v4 + `next/font` + security headers | ✅ | `next.config.ts`, `globals.css`, `.env.example` |
| 1 | Shared UI primitives, storefront layouts, Figma editorial homepage, all missing pages, `/admin` shell, SEO, mobile visual audit (320–1920px) | ✅ | All issues fixed and re-verified |
| 2 | Drizzle ORM (`mysql2`) lazy connection pool, canonical `DB_*` TiDB Cloud + Hostinger MySQL 8 SSL/UTC config, deadlock/write-conflict retry, `.env.local` CLI loader | ✅ | `src/lib/db/{config,index}.ts`, `scripts/load-env.ts`, `src/lib/env.ts` |
| 2 | 34-table MySQL 8 / TiDB schema & reviewed forward-only SQL migration + migration runner | ✅ | `src/lib/db/schema/*`, `drizzle/0000_wandering_bushwacker.sql`, `scripts/db-migrate.ts` (not yet executed; awaiting owner approval) |
| 2 | Separate Customer & Admin auth (`scrypt`, SHA-256 DB sessions, HttpOnly cookies, expiry/revocation, anti-enumeration), `Origin`/`Referer` CSRF protection, RBAC permissions, MySQL rate limiter | ✅ | `src/lib/auth/*` (`csrf.ts` enforced on all state-changing browser API routes) |
| 2 | Database-backed product repository & storefront `queries.ts` (production fixture lockout) | ✅ | `src/features/products/{repository,queries}.ts` |
| 2 | Modular shipping rules, coupon validation/claiming, atomic concurrency-safe inventory reservations + expiry cleanup, server-authoritative cart & guest merge, transactional idempotent pending orders + snapshots + ownership + guest tracking | ✅ | `src/features/{shipping,coupons,inventory,cart,orders}/*` |
| 2 | Zod-validated API routes (`/api/auth/*`, `/api/products/*`, `/api/cart/*`, `/api/checkout/quote`, `/api/orders/*`, `/api/jobs/release-reservations`) | ✅ | 16 API route handlers + `src/lib/http.ts` |
| 2 | Unit test suite (`pnpm test`) + TypeScript + ESLint + production build | ✅ | 14 files / 40 tests passing; zero build/lint/type errors |
| 2 | Destructive MySQL integration test suite (`pnpm test:integration`) | ⛔ | Intentionally NOT run against single shared TiDB database `fazcco-web-db` (`assertSafeTestDatabaseUrl` remains enforced; requires an isolated disposable test DB to execute safely) |
| 2 | Storefront UI wiring to Phase 2 backend APIs (BagProvider, Checkout, Auth, Account, Track Order) | ⬜ | Disconnected forms catalogued; ready to wire before or alongside Phase 3 |
| 2 | Documentation (`DATABASE_SETUP.md`, updated `ARCHITECTURE.md`, `DATABASE_PLAN.md`, `IMPLEMENTATION_ROADMAP.md`) | ✅ | Complete |
| 3 | Full Admin Panel: admin login UI, RBAC enforcement across modules, live Dashboard queries, Products, Categories, Inventory, Orders, Customers, Shipping rules, Content/Pages, Coupons, Reports, Audit logs, CSRF Origin hardening | ⬜ | Next phase |
| 4 | External integrations: Cloudinary mandatory upload/replace/delete lifecycle + retry queue, Razorpay orders + raw-body HMAC webhooks, Brevo email outbox, provider-independent WhatsApp adapter, modular Shipping (Shiprocket) adapter | ⬜ | Planned (credentials required to activate live providers) |
| 5 | Full security audit, DB portability & load checks, deployment guides for Vercel+TiDB and Hostinger+MySQL | ⬜ | Planned |
