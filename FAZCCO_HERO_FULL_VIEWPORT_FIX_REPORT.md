# FAZCCO — Hero Full-Viewport Height & Wordmark Size Report

## 1. Root Cause of Previous Shortfall
- The previous hero rule `sm:h-[min(62.5vw,100svh)]` capped the hero height at `62.5vw` whenever `62.5vw < 100svh`, which left a white strip below the hero on taller desktop/tablet aspect ratios.
- The previous wordmark rule `text-[clamp(3.25rem,min(15.5vw,21svh),13.5rem)]` capped the font size by `21svh` (`161px` at `768px` height), restricting the `FAZCCO` glyphs to ~50% of the viewport width.

---

## 2. Exact Hero & Wordmark Implementation (`src/app/(storefront)/page.tsx`)

### Hero Container
```tsx
<section
  aria-labelledby="hero-title"
  className="relative isolate h-[100svh] min-h-[540px] w-full overflow-hidden bg-[#75523e]"
>
  <Photo
    src={EDITORIAL_IMAGES.eye}
    alt=""
    priority
    sizes="100vw"
    className="absolute inset-0 -z-20"
    imgClassName="object-cover object-[center_42%]"
  />
  <h1
    id="hero-title"
    className="absolute inset-x-[4%] bottom-[clamp(20px,4.5vh,48px)] text-center font-brand text-[clamp(3.5rem,17vw,20.5rem)] font-semibold uppercase leading-[0.82] tracking-[0.02em] text-[#fffaf0] drop-shadow-[0_4px_24px_rgba(32,18,10,0.45)] select-none"
  >
    FAZCCO
  </h1>
</section>
```

- **Full-viewport sizing**: `h-[100svh] min-h-[540px] w-full` guarantees the eye photograph fills 100% of the initial viewport from top to bottom on desktop, tablet, and mobile without exposing any white strip or next-section content (`#story`).
- **Wordmark sizing & typography**: `text-[clamp(3.5rem,17vw,20.5rem)]` scales proportionally with viewport width (~74–77% visual glyph span across desktop, tablet, and mobile) while preserving `font-brand` (`Cinzel`), `font-semibold`, `tracking-[0.02em]`, `leading-[0.82]`, and `#fffaf0` with drop shadow.
- **Background composition**: `object-cover object-[center_42%]` keeps the eye centered between the floating frosted navbar and the enlarged `FAZCCO` wordmark.

---

## 3. Live Browser Visual Verification (`http://localhost:3000/`)

Verified via Chrome DevTools (`emulate` + `take_snapshot` + `get_css_styles` + `take_screenshot`) across all 5 target viewports:

| Viewport | Hero Rect (`W × H`) | `#story` Top | `#hero-title` `fontSize` | `#hero-title` Box (`W × H`) | Visual Result |
| --- | --- | --- | --- | --- | --- |
| **Desktop `1366 × 768`** | `1351.2 × 768px` | `768px` | `232.288px` (`Cinzel`) | `1243.12 × 190.48px` (`bottom: 34.56px`) | Full-height hero, zero white strip, navbar + butterfly logo + eye + full wordmark (~74–76% glyph width) visible with no clipping/overlap. |
| **Desktop `1440 × 900`** | `1424.8 × 900px` | `900px` | `244.8px` (`Cinzel`) | `1310.82 × 200.73px` (`bottom: 40.5px`) | Full-height hero, zero white strip, balanced composition, no clipping/overlap. |
| **Desktop `1920 × 1080`** | `1904.8 × 1080px` | `1080px` | `326.4px` (`Cinzel`) | `1752.43 × 267.64px` (`bottom: 48px`) | Full-height hero, zero white strip, generous framing, ~75–77% glyph width, no clipping/overlap. |
| **Tablet `768 × 1024`** | `752.8 × 1024px` | `1024px` | `130.56px` (`Cinzel`) | `692.6 × 107.05px` (`bottom: 46.08px`) | Single-row floating navbar, full portrait eye frame, unclipped wordmark, zero horizontal overflow. |
| **Mobile `390 × 844`** | `390.4 × 844px` | `844px` | `66.368px` (`Cinzel`) | `359.18 × 54.41px` (`bottom: 37.98px`) | Centered mobile navbar with butterfly logo, full-height hero, unclipped wordmark, zero horizontal overflow. |

*(Note: During mobile dev-mode inspection, the Next.js Dev Tools `N` badge in the bottom-left corner slightly touched the bottom-left serif of `F`; this badge is development-only and does not render in production.)*

---

## 4. Verification Results

All checks ran after the final edit and passed:
- `pnpm typecheck` (`tsc --noEmit`): **Passed**
- `pnpm lint` (`eslint .`): **Passed**
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — `66` test files, `326` tests passed
- `pnpm build` (`next build`): **Passed** — compiled and generated `55/55` static pages
- All existing work (`Cinzel` wordmark font, butterfly logo, `Manrope` typography, email URL fixes, database schema, `design-reference/`) preserved untouched.
