# FAZCCO — Architecture

## Stack

| Concern | Choice | Reason |
|---|---|---|
| Framework | Next.js (App Router), TypeScript strict | Required |
| Styling | Tailwind CSS v4 (already in design) | Reuse tokens as-is |
| Fonts | `next/font/google` (self-hosted at build) | Removes render-blocking CSS import |
| DB access | **Drizzle ORM** (`mysql2` driver) + drizzle-kit migrations | MySQL dialect works on TiDB and Hostinger MySQL; no binary engine (Prisma's engine is heavier on serverless); typed SQL, transactions supported |
| Validation | Zod | One schema layer for forms, API, env |
| Passwords | `argon2` is native; use `@node-rs/argon2` or Node `crypto.scrypt` (no dependency). **Decision: `scrypt` from `node:crypto`** | Zero deps, works on Vercel and Hostinger |
| Sessions | Opaque random token, SHA-256 hash stored in DB, httpOnly+Secure+SameSite=Lax cookie | Revocable, no JWT secret rotation issues |
| Images | `cloudinary` SDK (server only) + `next/image` | Required |
| Payments | `razorpay` SDK (server) + Checkout.js script loaded only on pay step | Required |
| Email | Brevo REST via `fetch` (no SDK) | Avoids dependency |
| WhatsApp | Own adapter interface; `mock` + `disabled` providers | Provider undecided |
| Tests | Vitest | Cart, pricing, state machine, webhook idempotency |
| Lint | ESLint (`eslint-config-next`) | Required |

Genuinely necessary packages only: `next react react-dom drizzle-orm mysql2 zod cloudinary razorpay` and dev: `typescript tailwindcss @tailwindcss/postcss drizzle-kit vitest eslint eslint-config-next @types/*`. No UI library, no state library, no icon library (the design's inline SVG icons are reused).

## Portability rules (Vercel vs Hostinger)

- Only `process.env` configuration; no `@vercel/*` packages, no Edge-only APIs, no Vercel KV/Blob/Cron in business logic.
- DB: a single module `lib/db` exports a lazily created, cached `mysql2` pool (module-global, `connectionLimit` from env, default small: 5 on Hostinger, 3 on serverless). TLS toggled by `DATABASE_SSL=true` (TiDB Cloud requires it).
- Scheduled work (notification retries, Cloudinary deletion retries, reservation expiry) is exposed as secured routes `POST /api/jobs/<name>` guarded by `CRON_SECRET`. Vercel Cron, Hostinger cron, or any external pinger can call them. Retries are also attempted opportunistically after events.
- Hostinger must run Next.js as a Node app (`next start`); static export is not an option.

## Hardest design choice: hash routes → real routes

The supplied app uses `#catalog`, `#product/<id>`. These become `/products`, `/products/[slug]`, `/categories/[slug]`, etc. The `#story/#routine/#ingredients/#collection` anchors remain in-page anchors on `/`.

## Product imagery

The design draws packaging as procedural SVG (`ProductArt`) because no photos exist. Resolution:
- Products get Cloudinary images through the admin (mandatory lifecycle).
- When a product has **no image**, the storefront renders the design's SVG packaging as a *visual placeholder* (component `ProductVisual`). This is a presentation fallback driven by DB fields (`name`, a nullable `pack_style`, `tint`), not product data.

## Layout (implemented through Phase 2)

```
src/
  app/
    (storefront)/ page, products, categories, search, cart, checkout, auth, account, track-order, legal pages
    admin/ (own layout, noindex, hidden in prod until Phase 3 auth)
    api/
      auth/ (register, login, logout, me, forgot-password, reset-password)
      products/ (list, [slug])
      cart/ (get, items, items/[variantId], coupon)
      checkout/quote/
      orders/ (list/create, [orderNumber], track)
      jobs/release-reservations/ (CRON_SECRET guarded)
  components/ ui/ layout/ shared/
  features/ products shipping coupons inventory cart orders customers auth checkout pages admin
  lib/
    db/ (config.ts, index.ts, schema/{common,identity,media,catalog,inventory,commerce,operations,index}.ts)
    auth/ (password.ts, tokens.ts, cookies.ts, permissions.ts, rate-limit.ts, customer-auth.ts, admin-auth.ts)
    validation/ (schemas.ts)
    env.ts, errors.ts, http.ts, money.ts, ulid.ts
  config/ content/ dev-fixtures/ tests/integration/
scripts/ db-migrate.ts
drizzle/ 0000_wandering_bushwacker.sql (+ meta)
docs/
design-reference/ (original Vite sources, kept untouched)
```

Server Components by default. Client components only for: mobile menu, bag drawer, quantity steppers, shelf scroller, checkout form, admin nav, modal/gallery.

## Key flows (Phase 2 backend foundation implemented)

- **Database access (`src/lib/db/`)**: lazy `mysql2` pool cached on `globalThis`, configured via canonical `DB_HOST`/`DB_PORT`/`DB_USERNAME`/`DB_PASSWORD`/`DB_DATABASE`/`DB_SSL` variables (with conflict rejection if combined with `DATABASE_URL`), UTC (`timezone: "Z"`), TLSv1.2 + certificate verification for TiDB Cloud and configurable `DB_SSL=false` for Hostinger MySQL 8, bounded retry wrapper `withTransaction()` for deadlocks & TiDB write conflicts, `classifyDbError()` distinguishing `unavailable` vs `error`. Never connects during static Next.js build.
- **Authentication, CSRF & RBAC (`src/lib/auth/`)**: Node `crypto.scrypt` password hashing, 256-bit opaque tokens stored as SHA-256 hashes in separate `customer_sessions` / `admin_sessions` tables, HttpOnly/SameSite=Lax/Secure-in-prod cookies, explicit `Origin`/`Referer`/`Sec-Fetch-Site` CSRF validation (`assertSameOrigin`) on all state-changing browser API routes, constant-time dummy verification + generic error responses preventing account enumeration, portable MySQL `rate_limits`, and server-side RBAC (`requireAdminPermission`). Zero default credentials.
- **Catalog (`src/features/products/`)**: Drizzle repository (`repository.ts`) wired into `queries.ts`. Production strictly blocks fixture fallback (`NODE_ENV !== "production" && USE_DEV_FIXTURES === "true"`).
- **Cart & Checkout (`src/features/cart/`, `src/features/coupons/`, `src/features/shipping/`, `src/features/inventory/`, `src/features/orders/`)**: server-authoritative pricing in integer paise; guest & customer DB carts with automatic merge on login/register; atomic conditional SQL inventory reservation (`on_hand - reserved >= qty`, sorted by `variant_id` to prevent deadlocks) with TTL and `POST /api/jobs/release-reservations` cleanup; idempotent pending order creation (`status: "pending_payment"`, `paymentStatus: "pending"`); immutable `order_items` & `order_addresses` snapshots; strict customer ownership checks; unpredictable `trackingToken` (SHA-256 hashed) + rate-limited guest tracking.
- **Deferred to Phase 4**: Razorpay order creation & raw-body HMAC webhook verification (orders remain `pending` until verified), Cloudinary upload/replace/delete lifecycle (`media_assets` & `media_deletion_queue` tables ready), Brevo email outbox & WhatsApp adapter (`notifications` table ready), Shiprocket adapter (`ShippingProvider` interface ready).

## Open decisions (status)

1. **Replace Vite/Figma Make setup with Next.js in place:** Approved and completed in Phase 1; original preserved under `design-reference/`.
2. **Tax/GST:** Kept configurable (not hardcoded); finalized in Phase 2/3 settings.
3. **Product variants:** Supported optionally (every product has at least one default variant; multi-variant picker renders automatically when >1 variant exists).
4. **Guest checkout:** Supported in the checkout flow and planned DB schema.
5. **Currency:** INR (stored everywhere as integer paise).
6. **Customer email verification before first order:** Default remains not required for guest checkout; required for sensitive account actions.

## Risks

- Figma Make tooling is entangled with the dev server; migration must not corrupt the design source.
- Everything is hardcoded in one 400-line file with percentage-based layout; faithful extraction needs pixel comparison.
- TiDB differences: no `SELECT ... FOR UPDATE` surprises (supported), optimistic transactions may return write-conflict (retry wrapper needed); AUTO_INCREMENT not contiguous — use UUID/ULID public ids.
- Free tiers: Cloudinary credits, TiDB request units, Vercel function time; counters + limits planned.
- Razorpay webhooks can arrive before the browser verify call — both paths must be idempotent.
- The file shows mojibake (`â‚¹`) in terminal output; confirm source is UTF-8 before moving strings.
