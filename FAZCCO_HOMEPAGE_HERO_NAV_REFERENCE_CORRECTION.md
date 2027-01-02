# FAZCCO — Homepage Hero & Floating Navigation Reference Correction

## 1. Root Cause of the Visual Mismatch
1. **Hero background asset**: `EDITORIAL_IMAGES["hero-campaign"]` in `src/lib/editorial-images.ts` and the persisted `home_sections` row in `site_settings` pointed to `fazcco/homepage/hero-campaign.webp`, a generic portrait composition rather than the macro eye and natural skin texture photography from the approved reference (`design-reference/public/images/eye.webp`).
2. **Header positioning & scroll behavior**: `SiteHeader` (`src/components/layout/site-header.tsx`) used `absolute` positioning on `/` instead of `fixed`, so it did not remain usable on scroll, and its corner radius/padding/tablet inset (`sm:inset-x-[8.3%]` at 768px) needed refinement to match the proportions of the floating glass bar in the reference.
3. **Hero wordmark scale & framing**: The `<h1>` `FAZCCO` wordmark in `src/features/cms/components/home-sections-renderer.tsx` used `text-[clamp(3.5rem,17vw,20.5rem)]` with `object-[center_35%]`, which oversized the wordmark relative to the reference and shifted the macro eye framing.

## 2. Components & Files Modified
- [src/lib/editorial-images.ts](file:///d:/FEDONIX/fazcco/src/lib/editorial-images.ts) — Updated `EDITORIAL_IMAGES["hero-campaign"]` to the new Cloudinary macro hero asset.
- [src/components/layout/site-header.tsx](file:///d:/FEDONIX/fazcco/src/components/layout/site-header.tsx) — Refined floating glass header styling, tablet/desktop horizontal insets, and scroll-aware contrast transition.
- [src/features/cms/components/home-sections-renderer.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/home-sections-renderer.tsx) — Adjusted hero image `object-[center_43%]` framing, subtle contrast gradient, and `FAZCCO` wordmark scale/positioning.
- Database (`site_settings` key `home_sections`) — Updated the persisted `hero.imageUrl` to the new Cloudinary URL so the live CMS-backed homepage serves the macro hero image.

## 3. Hero Image Asset Selected & Source
- **Source**: `design-reference/public/images/eye.webp` (1536 × 1024 macro skincare editorial photograph of an eye and hydrated skin texture).
- **Cloudinary Asset**: `https://res.cloudinary.com/qkvot2fh/image/upload/v1798871793/fazcco/homepage/hero-macro-eye.webp` (`fazcco/homepage/hero-macro-eye`).

## 4. Floating Navigation Implementation
- **At top of `/` (`scrollY <= 40`)**: `fixed` floating bar (`inset-x-3 md:inset-x-[4%] lg:inset-x-[8.3%]`, `top-[clamp(12px,2vw,28px)]`, `rounded-[clamp(14px,1.35vw,20px)]`) with translucent warm-brown glass (`bg-[#47352b]/48`, `border-white/30`, `backdrop-blur-md`, `text-[#fffaf0]`).
- **On scroll (`scrollY > 40`)**: Smoothly transitions to `bg-[#3a2a21]/85`, `border-white/25`, `backdrop-blur-lg`, and a soft elevation shadow so links and icons remain readable over light sections below the hero without layout jumps or duplicate headers.
- **Structure preserved**: Left `BrandLogo` (butterfly + `FAZCCO` wordmark), centered CMS-managed navigation links (`About us`, `Catalog`, `Skincare`, `Ingredients`, `Recommended`), right action icons (Search, Account, Bag with hydrated item count), and mobile drawer (`#mobile-nav`) with `Escape` handling and `aria-*` attributes. Inner pages (`!isHome`) remain unchanged.

## 5. Wordmark Positioning & Responsive Behavior
- Rendered as real text (`<h1>`) using the centralized `font-brand` (`Cinzel`) token in `#fffaf0`.
- Positioned centered horizontally at `bottom-[clamp(24px,5vh,52px)]` with `inset-x-[4%]`.
- Sized responsively with `text-[clamp(3.4rem,14.5vw,13.5rem)]`, `font-medium`, `leading-[0.86]`, `tracking-[0.04em]`, and a subtle drop shadow over a light `from-[#2a190e]/40 via-transparent to-[#2a190e]/15` gradient.

## 6. Verification Results
- `pnpm typecheck`: Passed (`tsc --noEmit`).
- `pnpm lint`: Passed (`eslint .`, 0 errors, 0 warnings).
- `pnpm test`: Passed (89 test files, 422 tests passed).
- `pnpm build`: Passed (`next build`, 60 static pages generated).
- **Browser Visual QA (`http://localhost:3000`)**:
  - `1440×900` (Desktop): Floating glass navigation overlays the full-bleed macro eye hero with no solid cream strip; butterfly + `FAZCCO` left, 5 links centered, search/account/bag right; `FAZCCO` wordmark centered in the lower hero without clipping; scrolling keeps the header fixed with darker warm-brown glass contrast and zero layout jump.
  - `1920×1080` (Large Desktop): Clean proportions, alignment, wordmark readability, and zero horizontal overflow.
  - `768×1024` (Tablet): Single-row floating navigation with no wrapping or collisions; zero horizontal overflow.
  - `390×844` (Mobile): Compact floating header (menu left, butterfly + `FAZCCO` centered, search/account/bag right), full-bleed hero, readable `FAZCCO` wordmark, `#mobile-nav` opens and closes cleanly, zero horizontal overflow.
  - Console errors: 0.
