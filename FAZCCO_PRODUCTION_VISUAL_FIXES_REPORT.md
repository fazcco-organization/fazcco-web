# FAZCCO — Production Fixes, Hero Viewport & Typography Report

## 1. Root Cause & Fix: Localhost URL in Order Emails

### Root Cause
- `src/lib/env.ts` previously defaulted `NEXT_PUBLIC_SITE_URL` to `"http://localhost:3000"` (`z.string().url().default("http://localhost:3000")`) regardless of `NODE_ENV`.
- `src/config/site.ts` (`resolveSiteUrl`) also fell back to `"http://localhost:3000"` when `NEXT_PUBLIC_SITE_URL` was `undefined`, without rejecting `localhost` or loopback origins in production.
- Consequently, if `NEXT_PUBLIC_SITE_URL` was unset or set to `http://localhost:3000` in the Vercel production environment, `loadOrderEmailContext` in `src/features/notifications/order-emails.ts` silently passed `http://localhost:3000` into `renderOrderStatusEmail`, generating `http://localhost:3000/track-order?order=...` and `http://localhost:3000/images/fazcco-butterfly.png` in Brevo transactional emails.

### Changes Made
- **`src/config/site.ts`**: Enhanced `resolveSiteUrl(raw, { requireCanonical })` to:
  - Reject `undefined` when `requireCanonical` is `true` (never falling back to `localhost` in production).
  - Reject `localhost`, `*.localhost`, `127.0.0.1`, `0.0.0.0`, `::1`, and `[::1]`, as well as non-`https:` origins when `requireCanonical` is `true`.
  - Keep `http://localhost:3000` working in development/test when `requireCanonical` is `false`.
- **`src/lib/env.ts`**: Removed the unconditional `"http://localhost:3000"` Zod default on `NEXT_PUBLIC_SITE_URL` and added `getCanonicalSiteUrl()` using `resolveSiteUrl(..., { requireCanonical: isProduction() })`.
- **`src/features/notifications/order-emails.ts`**: Validated `env.NEXT_PUBLIC_SITE_URL` with `resolveSiteUrl(..., { requireCanonical: isProduction() })` before building `OrderEmailPayload`. In production, `notifyOrderStatusTransitionSafe` refuses to enqueue/send emails with `localhost` or invalid origins.
- **`src/features/notifications/order-email-templates.ts`**: Updated `buildAbsoluteUrl` to normalize via `resolveSiteUrl(siteUrl)` so the Track Your Order button, plain-text tracking link, and `/images/fazcco-butterfly.png` logo URL all use the validated canonical origin.
- **Tests**: Added production/development origin validation tests in `src/config/site.test.ts` and `src/features/notifications/order-emails.test.ts` verifying `https://fazcco-web-two.vercel.app` tracking/logo URLs, rejection of `localhost` in `NODE_ENV=production`, and continued `localhost` support in `NODE_ENV=development`.

---

## 2. Root Cause & Fix: Broken FAZCCO Logo in Production

### Root Cause
- Root `.gitattributes` tracks `*.png` with Git LFS (`filter=lfs diff=lfs merge=lfs -text`).
- `public/images/fazcco-butterfly.png` was committed as a 130-byte Git LFS pointer in Git (`oid sha256:5815f6e5be...`, `size 170285`).
- In local development, Git LFS hydrated the working tree to the 170,285-byte PNG, so the navbar, footer, admin console, and product visual SVG rendered correctly.
- In Vercel production builds (without Git LFS hydration), `public/images/fazcco-butterfly.png` remained a 130-byte LFS pointer text file, causing `/_next/image` and `/images/fazcco-butterfly.png` to fail to decode as a PNG and render as a broken image icon. (Editorial photos worked because they are served from Cloudinary via `src/lib/editorial-images.ts`.)

### Changes Made
- **`public/.gitattributes`**: Added `images/fazcco-butterfly.png -filter -diff -merge -text` (matching the existing `favicon.png` exemption).
- **Git index (`public/images/fazcco-butterfly.png`)**: Re-staged `public/images/fazcco-butterfly.png` without LFS so Git stores the actual `170,285`-byte PNG binary directly.
- Preserved `Butterfly`, `BrandLogo`, `BrandWordmark`, and all desktop/mobile navbar, footer, admin, and email logo references unchanged.

---

## 3. Homepage Hero Viewport Composition

### Changes Made
- **`src/app/(storefront)/page.tsx`**:
  - Replaced `sm:aspect-[8/5]` (which scaled height to `62.5vw` = `854px` at `1366px`, `900px` at `1440px`, and `1200px` at `1920px`, pushing the `FAZCCO` wordmark below the fold) with `aspect-[1.1] min-h-[300px] max-h-[88svh] sm:aspect-auto sm:h-[min(62.5vw,100svh)] sm:min-h-[520px]`.
  - Positioned the eye background with `imgClassName="object-[center_41%]"` to keep the eye centered between the floating navbar and bottom wordmark.
  - Refined the `FAZCCO` `<h1>` wordmark sizing to `text-[clamp(3.25rem,min(15.5vw,21svh),13.5rem)]` and `bottom-[clamp(16px,4%,36px)]`, preserving `font-brand` (`Cinzel`), `font-semibold`, `tracking-[0.02em]`, and `leading-[0.82]` while keeping the full wordmark visible in the initial desktop viewport.
- **`src/components/layout/site-header.tsx`**:
  - Refined home floating navbar top offset (`top-[clamp(12px,2vw,28px)]`) and height (`min-h-[clamp(52px,5.8vw,82px)]`) to give the hero composition balanced vertical breathing room without overlapping hero content.

### Responsive Viewport Verification (CSS Geometry)
- **1366 × 768** (and ~650px–768px browser viewport): Hero height resolves to `100svh`; `21svh` wordmark (`~136px–161px`) sits cleanly above the bottom edge with ~400px+ of clear eye framing below the navbar.
- **1440 × 900**: Hero height resolves to `100svh` (up to `900px`); wordmark (`~168px–189px`) is fully visible in the initial viewport.
- **1920 × 1080**: Hero height resolves to `100svh` (`1080px` vs. previous `1200px`); wordmark (`216px` / `13.5rem`) is fully visible above the fold.
- **Tablet & Mobile**: `sm:min-h-[520px]` on tablet and `aspect-[1.1] min-h-[300px] max-h-[88svh]` on mobile keep proportional framing without horizontal overflow.

---

## 4. Site-Wide Sans-Serif Typography (`Manrope`)

### Changes Made
- **`src/app/layout.tsx`**: Switched the primary sans-serif `next/font/google` loader from `DM_Sans` (`--font-dm-sans`) to `Manrope` (`--font-manrope`, weights `400`, `500`, `600`, `700`, `display: "swap"`). Kept `Cinzel` (`--font-cinzel` / `--font-brand`), `Playfair_Display` (`--font-playfair`), and `Bodoni_Moda` (`--font-bodoni`) unchanged.
- **`src/app/globals.css`**: Updated `--font-sans` to `var(--font-manrope), ui-sans-serif, system-ui, sans-serif;` and applied `font-family: var(--font-sans);` on `body` so navigation, buttons, product descriptions, prices, category labels, forms, checkout, account pages, admin console, and footer all inherit `Manrope`, while `--font-brand` (`Cinzel`) remains isolated for the FAZCCO wordmark.
- **`src/app/(storefront)/page.tsx` & `src/components/layout/site-header.tsx`**: Tuned homepage section headings (`font-semibold leading-[1.02] tracking-[-.03em]`), body copy (`leading-[1.6] lg:text-[15px]`), and nav links (`tracking-[0.01em]`) for `Manrope` legibility.

---

## 5. Verification Results

All checks ran after the final edit and passed:
- `pnpm typecheck` (`tsc --noEmit`): **Passed**
- `pnpm lint` (`eslint .`): **Passed**
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — `66` test files, `326` tests passed
- `pnpm build` (`next build`): **Passed** — compiled and generated `55/55` static pages
- Git check: No database migrations added, no new dependencies added, `design-reference/` untouched, `Cinzel` brand wordmark typography unchanged.

---

## 6. Remaining Manual Vercel Configuration

Before or alongside deploying these changes to Vercel:
1. In **Vercel Project Settings → Environment Variables (Production)**, set:
   ```text
   NEXT_PUBLIC_SITE_URL=https://fazcco-web-two.vercel.app
   ```
   (Ensure there is no trailing slash, no `http://localhost:3000`, and that it is enabled for the **Production** environment.)
2. Trigger a fresh production deployment so Vercel builds with the non-LFS `public/images/fazcco-butterfly.png` binary and the updated `NEXT_PUBLIC_SITE_URL`.
