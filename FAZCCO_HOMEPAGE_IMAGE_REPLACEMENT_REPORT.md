# FAZCCO Homepage Image Replacement & Cloudinary Cleanup Report

**Date:** 2026-12-30  
**Status:** Complete — All 9 homepage campaign assets generated, logo-composited, uploaded to Cloudinary (`fazcco/homepage/`), integrated into the homepage, visually verified across 4 viewports, and verified via `typecheck`, `lint`, `test`, and `build`.

---

## 1. Old Image Inventory (Replaced & Deleted from Cloudinary)

| Old Key | Old Public ID | Old Delivery URL | Dimensions | Issues Identified |
|---|---|---|---|---|
| `cream` | `fazcco/editorial/cream` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197956/fazcco/editorial/cream.webp` | `1920 × 640` | Generic cream swirl reused without cohesive campaign tie-in |
| `eye` | `fazcco/editorial/eye` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197958/fazcco/editorial/eye.webp` | `1536 × 1024` | Skin close-up reused across Hero, Ingredients bg, and Routine heading |
| `hero` | `fazcco/editorial/hero` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197959/fazcco/editorial/hero.webp` | `1536 × 864` | Reused across Recommended bg and Routine heading |
| `open` | `fazcco/editorial/open` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197960/fazcco/editorial/open.webp` | `1024 × 1024` | AI-generated 4-wing butterfly & non-Cinzel wordmark on jar (shared with `/about`) |
| `range-editorial` | `fazcco/editorial/range-editorial` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197961/fazcco/editorial/range-editorial.webp` | `764 × 508` | AI-generated wrong logo on all 4 products; low resolution (`764px`) |
| `ritual` | `fazcco/editorial/ritual` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197962/fazcco/editorial/ritual.webp` | `1280 × 1024` | AI-generated wrong logo & generic serif text on jar |
| `routine-editorial` | `fazcco/editorial/routine-editorial` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197963/fazcco/editorial/routine-editorial.webp` | `764 × 508` | AI-generated wrong logo; bottle bases cut off & pump tops near edge |
| `serum-editorial` | `fazcco/editorial/serum-editorial` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197964/fazcco/editorial/serum-editorial.webp` | `764 × 508` | AI-generated wrong logo; `1.5:1` landscape cropped into `0.76:1` portrait |
| `wash-editorial` | `fazcco/editorial/wash-editorial` | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197965/fazcco/editorial/wash-editorial.webp` | `764 × 508` | AI-generated wrong logo; `1.5:1` landscape cropped into `0.76:1` portrait |

---

## 2. New Image Inventory (`fazcco/homepage/*`)

| # | Key / Public ID | Format & Dimensions | Cloudinary Delivery URL | Description & Homepage Usage |
|---|---|---|---|---|
| 1 | `fazcco/homepage/hero-campaign` | `webp`, `1344 × 756` (145,748 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615764/fazcco/homepage/hero-campaign.webp` | Golden-hour editorial beauty portrait with warm caramel/cream tones. Used in Hero section (`#hero-title`) and Routine heading thumbnail. |
| 2 | `fazcco/homepage/cream-jar-campaign` | `webp`, `1152 × 864` (45,520 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615766/fazcco/homepage/cream-jar-campaign.webp` | Frosted glass cream jar with suspended brushed-gold lid on warm sandstone; full margins. Used in `#story`, Routine "Tone" tile, and `/about` (`open` alias). |
| 3 | `fazcco/homepage/serum-campaign` | `webp`, `864 × 1152` (65,144 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615767/fazcco/homepage/serum-campaign.webp` | `3:4` portrait frosted dropper serum bottle on travertine plinth with olive sprigs; full dropper tip to base inside frame. Used in "Pure care by nature" (left `aspect-[.76]`). |
| 4 | `fazcco/homepage/moisturizer-campaign` | `webp`, `864 × 1152` (71,070 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615768/fazcco/homepage/moisturizer-campaign.webp` | `3:4` portrait matte ivory pump bottle with brushed-gold dispenser on travertine; full nozzle to base inside frame. Used in "Pure care by nature" (middle `aspect-[.76]`). |
| 5 | `fazcco/homepage/skincare-collection` | `webp`, `1344 × 756` (83,802 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615769/fazcco/homepage/skincare-collection.webp` | 4-piece FAZCCO collection (cream jar, dropper serum, tall pump bottle, night cream jar) on sunlit travertine with ~20% margins. Used in "Pure care by nature" (right), "All-in-one skincare routine" (bottom left), and "Night care" tile. |
| 6 | `fazcco/homepage/skincare-routine` | `webp`, `1344 × 756` (88,580 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615770/fazcco/homepage/skincare-routine.webp` | Three cylindrical pump bottles (ivory, warm beige, muted sage-olive) with full pump tops and bases cleanly framed. Used in "All-in-one skincare routine" (top right) and "Cleanse" tile. |
| 7 | `fazcco/homepage/ingredients-campaign` | `webp`, `1024 × 1024` (101,580 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615771/fazcco/homepage/ingredients-campaign.webp` | `1:1` frosted glass moisturizer jar on travertine slab beside cream swatch and beige linen, with open space for floating ingredient badges. Used in `#ingredients`, Routine heading thumbnail, and "Moisturize" tile. |
| 8 | `fazcco/homepage/recommended-campaign` | `webp`, `1344 × 756` (117,992 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615773/fazcco/homepage/recommended-campaign.webp` | Warm bronze & espresso travertine editorial backdrop with olive-leaf shadows. Used as `#collection` ("Recommended products") and `#ingredients` background. |
| 9 | `fazcco/homepage/promotional-banner` | `webp`, `1344 × 448` (21,282 B) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798615774/fazcco/homepage/promotional-banner.webp` | `3:1` macro silky whipped ivory cream texture. Used in bottom philosophy banner and Routine heading wide thumbnail. |

---

## 3. Logo Compositing Details

- **Authoritative Source Asset:** `public/images/FAZCCO_logo_transparent.png` (`1913 × 774`, RGBA transparent PNG) — preserves the exact two-wing golden-ochre FAZCCO butterfly and Cinzel wordmark.
- **Method:** All 6 product-bearing photographs (`cream-jar-campaign`, `serum-campaign`, `moisturizer-campaign`, `skincare-collection`, `skincare-routine`, `ingredients-campaign`) were generated with completely blank, unbranded packaging and then deterministically composited via `.NET System.Drawing` (`HighQualityBicubic` interpolation, `0.88–0.90` alpha blending) so every jar and bottle carries the exact official FAZCCO mark with zero AI text/logo distortion.

---

## 4. Cloudinary Cleanup & Retained Shared Assets

- **Deleted Obsolete Assets (verified `result: "ok"` and `0` remaining under `fazcco/editorial/`):**
  - `fazcco/editorial/cream`
  - `fazcco/editorial/eye`
  - `fazcco/editorial/hero`
  - `fazcco/editorial/open`
  - `fazcco/editorial/range-editorial`
  - `fazcco/editorial/ritual`
  - `fazcco/editorial/routine-editorial`
  - `fazcco/editorial/serum-editorial`
  - `fazcco/editorial/wash-editorial`
- **Deliberately Retained Assets:**
  - `fazcco/media/*` (8 client-supplied product catalog assets used by `/products`, `/products/[slug]`, `/categories/[slug]`, `/search`, `/admin/media`, and the homepage Recommended products shelf).
  - `public/images/FAZCCO_logo_transparent.png`, `public/images/fazcco-butterfly.png`, and `public/images/fazcco-logo-*.png` (brand UI assets).
  - `src/app/(storefront)/about/page.tsx` continues to reference `EDITORIAL_IMAGES.open`, which now resolves to `fazcco/homepage/cream-jar-campaign.webp` without modifying `about/page.tsx`.

---

## 5. Visual Quality Assurance (Chrome DevTools)

Inspected `http://localhost:3000/` across `1366×768`, `1440×900`, `1920×1080`, and `390×844`:
- **Image Delivery:** All 23 image requests returned HTTP `200` with `naturalWidth > 0`, 0 broken images, 0 failed network requests, and 0 console errors.
- **Framing & Logos:** All lids, pump nozzles, dropper tips, and bottle bases are 100% visible without cropping or stretching across desktop and mobile. Official FAZCCO butterfly and Cinzel wordmark render crisply on every product.
- **Typography & Contrast:** Hero `FAZCCO` display wordmark, floating navbar, ingredient pills, and bottom philosophy banner maintain strong contrast across all tested viewports.

---

## 6. Automated Verification Results

| Check | Command | Result |
|---|---|---|
| TypeScript | `pnpm typecheck` | **PASS** (exit code 0) |
| ESLint | `pnpm lint` | **PASS** (exit code 0) |
| Unit & Component Tests | `pnpm test` | **PASS** — 66 test files, 326 tests passed (exit code 0) |
| Production Build | `pnpm build` | **PASS** — Next.js 16.5.3 compiled & generated 55 static/dynamic routes (exit code 0) |

---

## 7. Final Local Asset Cleanup Verification

- **Updated References Before Deletion:**
  - Updated `src/app/layout.tsx` (`metadata.openGraph.images`) from `/images/hero.webp` to `EDITORIAL_IMAGES["hero-campaign"]`.
  - Removed the obsolete `EDITORIAL_UPLOADS` block (`fazcco/editorial/*`) from `scripts/upload-cloudinary-media.ts`, leaving `PRODUCT_MEDIA_UPLOADS` (`fazcco/media/*`) intact.
- **Deleted Obsolete Local Files (`public/images/`):**
  - `public/images/cream.webp`
  - `public/images/eye.webp`
  - `public/images/hero.webp`
  - `public/images/open.webp`
  - `public/images/range-editorial.webp`
  - `public/images/ritual.webp`
  - `public/images/routine-editorial.webp`
  - `public/images/serum-editorial.webp`
  - `public/images/wash-editorial.webp`
- **Preserved Local Assets:**
  - `public/images/fazcco-butterfly.png` (170,285 B — used by `Butterfly` & `ProductVisual`)
  - `public/images/fazcco-logo-dark.png` (53,346 B — used by order email templates & tests)
  - `public/images/fazcco-logo-light.png` (37,306 B — official FAZCCO light logo)
  - `public/images/fazcco-wordmark-light.png` (3,438 B — official FAZCCO light wordmark)
  - `public/images/FAZCCO_logo_transparent.png` (290,302 B — official FAZCCO master logo)
  - `public/favicon.png` (12,966 B — site favicon)
  - `public/client-given-Images/*` (source product catalogue photographs)
- **Post-Cleanup Verification:**
  - Repository search across `src/`, `scripts/`, and `docs/`: **0** remaining references to the 9 deleted files or `fazcco/editorial`.
  - Browser reload (`http://localhost:3000/`, cache disabled): all images loaded with HTTP `200`/`304`, zero 404s, and zero console errors.
  - Re-ran `pnpm typecheck` (0), `pnpm lint` (0), `pnpm test` (66 test files, 326 tests passed), and `pnpm build` (55 routes built).
