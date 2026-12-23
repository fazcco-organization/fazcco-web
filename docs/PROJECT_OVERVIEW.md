# FAZCCO — Project Overview

Status: **Phase 1 complete.** The project has been converted in place from the original Figma Make (Vite) export to Next.js App Router with TypeScript strict mode and Tailwind CSS v4. All original Figma Make files remain preserved and hash-verified inside `design-reference/`.

## Current repository layout

| Area | Location | Notes |
|---|---|---|
| Preserved Figma Make source | `design-reference/` | 36 files preserved untouched (`src/App.tsx`, CSS, Vite config, `.figma/`, `public/`) |
| Storefront routes | `src/app/(storefront)/` | Home (`/`), `/products`, `/products/[slug]`, `/categories/[slug]`, `/search`, `/cart`, `/checkout`, `/checkout/{success,failed,pending}`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/account` (`orders`, `orders/[id]`, `addresses`), `/track-order`, `/about`, `/contact`, 4 legal policy pages, `loading`, `error`, `not-found` |
| Admin shell | `src/app/admin/` | Separate layout (`noindex`), responsive sidebar/mobile nav, `/admin` + 10 module routes (`/admin/[section]`). Hidden in production unless `ADMIN_SHELL_PREVIEW=true` until Phase 3 auth lands |
| Shared UI & layout | `src/components/{ui,layout,shared}/` | `Button`, `Fields`, `Badge`, `Modal`, `ConfirmDialog`, `QuantityStepper`, `Price`, `Pagination`, `Photo`, `Skeleton`, `SiteHeader`, `SiteFooter`, `BagDrawer`, `PageFrame`, `StatePanel`, `PendingForm` |
| Feature modules | `src/features/*` | `products`, `cart`, `checkout`, `auth`, `customers`, `orders`, `pages`, `admin` |
| Development fixtures | `src/dev-fixtures/products.ts` | Gated strictly by `USE_DEV_FIXTURES=true` and visibly flagged by `DevFixtureBanner` |
| Editorial imagery | `public/images/` | Original 9 `.webp` assets reused intact + `favicon.png` |
| Documentation | `docs/` | Overview, design system, architecture, database plan, implementation roadmap |

## Verification summary (Phase 1)

- `pnpm typecheck` (`tsc --noEmit`): pass
- `pnpm lint` (`eslint .`): pass
- `pnpm test` (`vitest run`): 3 files / 6 tests pass
- `pnpm build` (`next build`): pass (36 prerendered/SSG pages + dynamic routes)
- Responsive audit: visually verified across all 11 viewport widths (`320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920`). Caught and fixed a Tailwind v4 `relative`/`absolute` cascade bug in `Photo` plus 4 mobile/drawer/sidebar polish items, then re-verified all fixes. Note: `chrome_devtools/evaluate_script` is blocked by a local permission rule, so responsive verification is visual (screenshots + snapshots) rather than script-measured.

## Next milestone

Phase 2: Database schema, Drizzle ORM (`mysql2`) compatibility layer for TiDB Cloud and Hostinger MySQL, migrations, repositories, authentication, and server-authoritative cart/inventory/checkout APIs.
