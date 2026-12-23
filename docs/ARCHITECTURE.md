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

## Layout (planned)

```
src/
  app/
    (storefront)/ page, products, categories, cart, checkout, orders, account, pages
    (auth)/ login, register, forgot, reset
    admin/ (own layout, noindex, session + permission guard)
    api/ payments/webhook (raw body), jobs/*, uploads/sign
  components/ ui/ layout/ shared/
  features/ products categories cart checkout orders customers payments shipping inventory
  lib/ db auth cloudinary razorpay brevo whatsapp validation env
  config/ types/
docs/
drizzle/ (migrations)
design-reference/ (original Vite sources, kept untouched)
```

Server Components by default. Client components only for: mobile menu, bag drawer, quantity steppers, shelf scroller, checkout form, admin forms.

## Key flows (summary; detail in later phases)

- **Cart**: guest cart in a signed httpOnly cookie holding only `{variantId, qty}`; logged-in cart in DB, merged on login. Prices never come from the client.
- **Checkout**: server recomputes lines, coupon, shipping (state rule), tax; reserves stock in a transaction; creates `pending` order, then Razorpay order; amount in paise.
- **Payment**: order is `paid` only after server-side signature verification on `/verify` **or** a verified webhook; webhook uses raw body HMAC; `payment_events.provider_event_id` unique for idempotency; reservation expiry job releases stock.
- **Cloudinary**: replace = upload → DB update (transaction) → delete old (only if unreferenced); failures go to `media_deletion_queue` with retries. Signed server-side upload; type/size validation.
- **Notifications**: `notifications` outbox table with unique `(event_key, channel)`, sent after commit, retried by job. Brevo and WhatsApp adapters behind one interface.
- **Shipping**: `ShippingProvider` interface; `manual-state-rules` first; Shiprocket adapter later.
- **Admin**: separate `admin_users` with roles/permissions; every server action calls `requirePermission()`; audit log on writes.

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
