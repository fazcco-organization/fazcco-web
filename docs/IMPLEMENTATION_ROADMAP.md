# FAZCCO — Implementation Roadmap

Legend: ✅ done · 🟡 partial · ⬜ planned · ⛔ blocked

| Phase | Item | Status | Notes |
|---|---|---|---|
| 0 | Inspect project, write architecture & design docs | ✅ | 5 docs created under `docs/` |
| 0 | Owner approval to convert Vite scaffold to Next.js in place | ✅ | Approved |
| 1 | Preserve original Vite/Figma Make files in `design-reference/` (verified) & `git init` | ✅ | 36 files hash-verified, no commits made |
| 1 | Next.js 16 (App Router) + TS strict + Tailwind CSS v4 + `next/font` + security headers | ✅ | `next.config.ts`, `globals.css`, `.env.example` |
| 1 | Shared UI primitives (`Button`, `Fields`, `Badge`, `Modal`, `ConfirmDialog`, `QuantityStepper`, `Price`, `Pagination`, `Photo`, `Skeleton`, `StatePanel`, `Breadcrumbs`) | ✅ | Reusable across storefront & admin |
| 1 | Layout (`SiteHeader` home + inner variants, mobile nav, `SiteFooter`, `BagDrawer`, `DevFixtureBanner`, `PageFrame`) | ✅ | 44px+ touch targets, keyboard/Escape support |
| 1 | Storefront pages from Figma design: Home (all 8 editorial sections), Catalog (`/products`), Product detail (`/products/[slug]` with `ProductGallery` & optional variants), Bag drawer | ✅ | Visually verified against original design |
| 1 | Missing customer pages: `/categories/[slug]`, `/search`, `/cart`, `/checkout`, `/checkout/{success,failed,pending}`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/account`, `/account/orders`, `/account/orders/[id]`, `/account/addresses`, `/track-order`, `/about`, `/contact`, `/shipping-policy`, `/returns-refunds`, `/privacy-policy`, `/terms`, `not-found`, `error`, `loading` skeletons | ✅ | Consistent design tokens; `PendingForm` prevents fake submissions |
| 1 | Separate `/admin` application shell (`/admin`, `/admin/[section]`) with responsive sidebar/mobile nav, `noindex`, production guard | ✅ | Layout shell only; no fake DB data |
| 1 | Development fixtures isolated in `src/dev-fixtures/`, gated by `USE_DEV_FIXTURES=true` | ✅ | Announced by `DevFixtureBanner`; never mistaken for production data |
| 1 | SEO (`metadata`, canonicals, Open Graph, JSON-LD `Product` & `BreadcrumbList`, `robots.ts`, `sitemap.ts`) | ✅ | Admin, account, auth, cart & checkout marked `noindex` |
| 1 | Quality gates (`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`) | ✅ | All exit 0; 6 unit tests passing |
| 1 | Mobile-first visual audit across 320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920px | ✅ | Visual audit via DevTools emulation; 1 critical (`Photo` cascade) & 4 minor issues found, fixed, and re-verified (`evaluate_script` was denied by local rule, so verification is visual rather than DOM-measured) |
| 2 | Drizzle ORM (`mysql2`) schema, TiDB/Hostinger MySQL connection pool, migrations | ⬜ | Next phase |
| 2 | Repositories & services, auth (customer + admin `scrypt` + DB sessions), server-side cart/inventory/checkout/order creation, automated business-logic tests | ⬜ | Next phase |
| 3 | Full Admin Panel: RBAC & permissions, live Dashboard queries, Products, Categories, Inventory, Orders, Customers, Shipping rules, Content/Pages, Coupons, Reports, Audit logs | ⬜ | Planned |
| 4 | External integrations: Cloudinary mandatory upload/replace/delete lifecycle + retry queue, Razorpay orders + raw-body HMAC webhooks, Brevo email outbox, provider-independent WhatsApp adapter, modular Shipping adapter | ⬜ | Planned (credentials required to activate live providers) |
| 5 | Full security audit, DB portability & load checks, deployment guides for Vercel+TiDB and Hostinger+MySQL | ⬜ | Planned |
