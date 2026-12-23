# FAZCCO storefront

Next.js (App Router) + TypeScript strict + Tailwind CSS v4. Converted from the original Figma Make / Vite app; the untouched original lives in `design-reference/`.

## Commands (use `pnpm`; `npm.ps1` is blocked on this machine)

- `pnpm dev` - dev server (http://localhost:3000)
- `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test`

## Structure

- `src/app/(storefront)` - customer pages; `src/app/admin` - admin shell (hidden in production unless `ADMIN_SHELL_PREVIEW=true`)
- `src/components/{ui,layout,shared}` - reusable components; `src/features/*` - feature modules
- `src/features/products/queries.ts` - the only storefront data entry point (fixtures are gated by `USE_DEV_FIXTURES=true`)
- `src/dev-fixtures` - development-only sample data, never production data
- `docs/` - architecture, design system, database plan, roadmap (keep updated)

## Rules

- Money is integer paise; the server is authoritative for prices, shipping, tax, stock and payment status.
- No secrets in code; see `.env.example`. Do not commit without owner approval.
- Server Components by default; add `"use client"` only for interactivity.
- Do not modify `design-reference/`.
- Design tokens are in `src/app/globals.css`; follow `docs/DESIGN_SYSTEM.md`.
- Use double quotes for strings containing apostrophes in JSX/TS.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
