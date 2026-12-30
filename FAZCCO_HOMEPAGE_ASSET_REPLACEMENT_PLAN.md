# FAZCCO Homepage Asset Replacement Plan (Stage 1 Audit)

**Date:** 2026-12-30  
**Scope:** `src/app/(storefront)/page.tsx`, `src/lib/editorial-images.ts`, and related Cloudinary assets under `fazcco/editorial/`.  
**Status:** Audit complete — no assets modified or deleted yet.

---

## 1. Homepage Section-by-Section Image Audit

### A. Editorial Images (`src/lib/editorial-images.ts` -> `fazcco/editorial/*`)

| Key (`EDITORIAL_IMAGES`) | Homepage Section(s) & Usage | Current Source URL | Cloudinary Public ID | Dimensions & Natural Aspect | Rendered Aspect / Fit | Shared With Other Pages? | Logo Issues | Framing / Cropping Issues |
|---|---|---|---|---|---|---|---|---|
| `eye` | 1. Hero section (`h-[100svh]`, full-bleed background)<br>2. Ingredients section (`#ingredients`, flipped background)<br>3. Routine heading inline thumbnail (`aspect-square w-[10%]`) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197958/fazcco/editorial/eye.webp` | `fazcco/editorial/eye` | `1536 × 1024` (`1.50:1`) | Full-bleed `object-cover object-[center_42%]`; `1:1` thumbnail | No | None (skin close-up) | Reused across 3 unrelated sections (Hero, Ingredients bg, Routine heading). Hero is a close-up eye rather than a cohesive product/brand campaign visual. |
| `open` | 1. Story section (`#story`: "A new philosophy of everyday skin care") | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197960/fazcco/editorial/open.webp` | `fazcco/editorial/open` | `1024 × 1024` (`1.00:1`) | `aspect-[1.16]` / `sm:aspect-[1.12]`, `object-[center_57%]` | **Yes** — `src/app/(storefront)/about/page.tsx` | **Incorrect logo**: AI-generated 4-winged butterfly & non-Cinzel "FAZCCO" text on frosted jar | Floating lid composition is good, but jar branding is inaccurate. |
| `serum-editorial` | 1. "Pure care by nature" (left card)<br>2. "A step-by-step skincare ritual" ("Tone" tile) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197964/fazcco/editorial/serum-editorial.webp` | `fazcco/editorial/serum-editorial` | `764 × 508` (`1.50:1`) | `aspect-[.76]` (portrait!) & `aspect-[1.47]` (landscape) | No | **Incorrect logo**: AI-generated butterfly & distorted "FAZCCO" text on dropper bottle | Landscape `1.50:1` image placed in a `0.76:1` portrait container on desktop, causing heavy horizontal cropping of olive leaves; low source resolution (`764px` wide). |
| `wash-editorial` | 1. "Pure care by nature" (middle card)<br>2. "A step-by-step skincare ritual" ("Cleanse" tile) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197965/fazcco/editorial/wash-editorial.webp` | `fazcco/editorial/wash-editorial` | `764 × 508` (`1.50:1`) | `aspect-[.76]` (portrait!) & `aspect-[1.47]` (landscape) | No | **Incorrect logo**: AI-generated butterfly & distorted "FAZCCO" text on pump bottle | Landscape `1.50:1` image placed in a `0.76:1` portrait container; low source resolution (`764px` wide). |
| `range-editorial` | 1. "Pure care by nature" (right bottom card)<br>2. "All-in-one skincare routine" (bottom left card)<br>3. "A step-by-step skincare ritual" ("Night care" tile) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197961/fazcco/editorial/range-editorial.webp` | `fazcco/editorial/range-editorial` | `764 × 508` (`1.50:1`) | `aspect-[2.15]`, `aspect-[1.85]`, `aspect-[1.47]` | No | **Incorrect logo**: AI-generated butterfly & distorted "FAZCCO" text on all 4 products | Low resolution (`764 × 508`) stretched into wide `2.15:1` / `1.85:1` frames, risking vertical cropping of pump top & base. |
| `routine-editorial` | 1. "All-in-one skincare routine" (top right card) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197963/fazcco/editorial/routine-editorial.webp` | `fazcco/editorial/routine-editorial` | `764 × 508` (`1.50:1`) | `aspect-[1.93]` | No | **Incorrect logo**: AI-generated butterfly & distorted "FAZCCO" text on all 3 bottles | **Severely cropped**: Pump tops nearly touch top edge and bottle bases are completely cut off; even worse when cropped to `1.93:1`. |
| `ritual` | 1. Ingredients section (`#ingredients`, foreground product)<br>2. Routine heading inline thumbnail (`aspect-[2.8] w-[27%]`)<br>3. "A step-by-step skincare ritual" ("Moisturize" tile) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197962/fazcco/editorial/ritual.webp` | `fazcco/editorial/ritual` | `1280 × 1024` (`1.25:1`) | `aspect-square` (`1:1`), `aspect-[2.8]`, `aspect-[1.47]` | No | **Incorrect logo**: AI-generated butterfly & generic serif "FAZCCO / Moisturizer" | Reused across 3 slots; in `aspect-[2.8]` banner thumbnail, jar top/bottom get cropped. |
| `hero` | 1. Routine heading inline thumbnail (`aspect-square w-[10%]`)<br>2. Recommended products (`#collection`, background) | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197959/fazcco/editorial/hero.webp` | `fazcco/editorial/hero` | `1536 × 864` (`1.78:1`) | `aspect-square` & full-bleed `object-[right_55%]` | No | None (skin close-up) | Reused across unrelated sections; skin close-up rather than dedicated campaign background. |
| `cream` | 1. Bottom philosophy banner ("Formulated with intention. Designed for real skin.") | `https://res.cloudinary.com/qkvot2fh/image/upload/v1798197956/fazcco/editorial/cream.webp` | `fazcco/editorial/cream` | `1920 × 640` (`3.00:1`) | Wide banner `min-h-[210px]` | No | None (cream texture) | Pure cream swirl background; lacks cohesive product/brand campaign depth. |

### B. Product Shelf Images (`#collection` -> `Recommended products`)
- Rendered via `<ProductVisual>` using `featured.data` from `getFeaturedProducts(8)` (`fazcco/media/*` assets in `src/dev-fixtures/products.ts` / database `media_assets`).
- **Status:** These are real client-supplied product photos (`fazcco/media/beetroot-lip-balm`, `face-serum`, `face-wash-bottle-box`, `retinol-night-cream`, `rice-water-toner`, `sunscreen-spf50`). They are shared with `/products`, `/products/[slug]`, `/categories/[slug]`, `/search`, and the admin media library. **Retain all `fazcco/media/*` assets untouched.**

### C. Brand Logo & Butterfly Assets (`public/images/*`)
- `public/images/FAZCCO_logo_transparent.png` (`1913 × 774`, RGBA) — **Authoritative official FAZCCO butterfly + Cinzel wordmark** (matches user-supplied reference).
- `public/images/fazcco-butterfly.png` (`737 × 406`) — Used by `<Butterfly />` in `BrandLogo` and the bottom philosophy banner. **Retain untouched.**
- `public/images/fazcco-logo-dark.png`, `fazcco-logo-light.png`, `fazcco-wordmark-light.png` — **Retain untouched.**

---

## 2. Replacement Plan (`fazcco/homepage/*`)

Each new image will be generated at high resolution with clean, unbranded minimalist packaging and generous negative space (no cropped lids, pumps, or bases), then deterministically composited with `public/images/FAZCCO_logo_transparent.png` (or its extracted/recolored official mark) before uploading to Cloudinary under `fazcco/homepage/`.

| # | New Cloudinary Public ID | Target Aspect / Resolution | Homepage Slot(s) Replaced | Visual & Framing Specification |
|---|---|---|---|---|
| 1 | `fazcco/homepage/hero-campaign` | `16:9` (`1920 × 1080`) | Hero section (`#hero-title` background) | Warm editorial skincare campaign scene (sunlit skin / stone / soft cream & muted olive tones) with clear lower third for the `FAZCCO` display wordmark. |
| 2 | `fazcco/homepage/cream-jar-campaign` | `4:3` (`1400 × 1050`) | Story section (`#story`) & `about/page.tsx` (`open` slot) | Frosted glass cream jar with brushed gold lid suspended above, full jar & lid centered with generous warm ivory negative space; official FAZCCO logo composited cleanly on jar front. |
| 3 | `fazcco/homepage/serum-campaign` | `4:5` (`1200 × 1500`) | "Pure care by nature" (left `aspect-[.76]`) & "Tone" tile | Frosted glass dropper serum bottle with gold collar on travertine stone with olive sprigs; full dropper tip to base visible with ample margins; official FAZCCO logo composited on label. |
| 4 | `fazcco/homepage/moisturizer-campaign` | `4:5` (`1200 × 1500`) | "Pure care by nature" (middle `aspect-[.76]`) & "Cleanse" tile | Matte cream pump cleanser/moisturizer bottle with brushed gold pump on warm stone; full pump nozzle to base visible with ample margins; official FAZCCO logo composited on bottle. |
| 5 | `fazcco/homepage/skincare-collection` | `16:9` (`1600 × 900`) | "Pure care by nature" (bottom right `aspect-[2.15]`), "All-in-one skincare routine" (bottom left `aspect-[1.85]`), & "Night care" tile | Complete 4-piece FAZCCO collection (cream jar, dropper serum, pump bottle, night cream jar) arranged on warm limestone with soft shadows; every lid/pump/base fully inside frame; official logo composited on each vessel. |
| 6 | `fazcco/homepage/skincare-routine` | `16:9` (`1600 × 900`) | "All-in-one skincare routine" (top right `aspect-[1.93]`) | Three minimalist skincare pump bottles in ivory, warm beige, and muted olive standing side-by-side with full pump tops and bases clearly visible and generous breathing room; official logo composited on each bottle. |
| 7 | `fazcco/homepage/ingredients-campaign` | `1:1` (`1200 × 1200`) | `#ingredients` foreground (`aspect-square`), "Moisturize" tile, & `#routine` heading thumbnail | Frosted glass moisturizer jar with brushed gold cap on travertine stone beside a smooth cream swatch and linen drape; full jar inside frame with space for floating ingredient pills; official logo composited on jar. |
| 8 | `fazcco/homepage/recommended-campaign` | `16:9` (`1600 × 900`) | `#collection` ("Recommended products" background) & `#routine` heading thumbnail | Warm bronze/espresso-toned editorial skincare backdrop with subtle botanical shadows and soft warm glow, designed to sit cleanly behind the product shelf. |
| 9 | `fazcco/homepage/promotional-banner` | `3:1` (`1920 × 640`) | Bottom philosophy banner ("Formulated with intention. Designed for real skin.") | Luxurious whipped ivory skincare cream texture with soft warm studio highlights and gentle contrast for the butterfly mark and dark olive headline. |

---

## 3. Cleanup & Safety Rules

- **Do not delete** `fazcco/editorial/*` until all 9 `fazcco/homepage/*` images are uploaded, verified, and integrated into `src/lib/editorial-images.ts` / `src/app/(storefront)/page.tsx`.
- **Verify zero remaining references** to `fazcco/editorial/*` across `src/`, `scripts/`, and tests before deleting `fazcco/editorial/*` from Cloudinary.
- **Never delete** `fazcco/media/*` or `public/images/FAZCCO_logo_transparent.png` / `fazcco-butterfly.png`.
- **Do not modify** `design-reference/` or unrelated storefront/admin pages.
