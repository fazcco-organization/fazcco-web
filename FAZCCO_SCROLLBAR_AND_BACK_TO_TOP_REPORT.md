# FAZCCO — Global Scrollbar & Scroll-Progress Back-to-Top Report

## 1. Implementation Summary

### Task 1 — Global Scrollbar Design (`src/app/globals.css`)
- Scoped custom scrollbar styling to `@media (pointer: fine)` so desktop pointer devices receive a refined custom scrollbar while mobile/touch devices retain native, smooth touch scrolling.
- **WebKit/Blink (Chrome, Edge)**:
  - Slim `7px` width/height (`::-webkit-scrollbar`).
  - Transparent track (`::-webkit-scrollbar-track`).
  - Rounded pill thumb (`border-radius: 9999px`) in a muted warm olive tone (`rgba(63, 67, 48, 0.32)`), transitioning smoothly (`200ms ease`) to a darker olive/gold tone on hover (`rgba(118, 92, 36, 0.62)`) and muted gold on active (`rgba(163, 108, 23, 0.78)`).
  - Removed scrollbar arrow buttons (`::-webkit-scrollbar-button { display: none; }`) and set transparent corners (`::-webkit-scrollbar-corner`).
- **Firefox**:
  - Wrapped `scrollbar-width: thin` and `scrollbar-color: rgba(63, 67, 48, 0.34) transparent` inside `@supports (-moz-appearance: none)` so Firefox renders a matching slim olive scrollbar without overriding Chrome/Edge's custom `::-webkit-scrollbar` styling.

### Task 2 — Floating Back-to-Top Button (`src/components/shared/scroll-to-top.tsx`)
- Created reusable client component `ScrollToTop`:
  - `44px × 44px` (`size-11`) circular floating button in FAZCCO's dark olive (`bg-olive/95`), warm ivory (`text-paper`), and muted gold (`border-gold/25`, `#c9933b` progress ring) palette with subtle shadow and backdrop blur.
  - SVG circular progress ring (`viewBox="0 0 44 44"`, `r="20"`, `circumference ≈ 125.66`) rotated `-90deg` so progress fills clockwise from `0%` at top to `100%` at bottom.
  - Appears after scrolling `300px` and hides again when returning above `300px`, with `aria-hidden={!visible}` and `tabIndex={visible ? 0 : -1}`.
  - Blurs on click so focus is not retained on the hidden button once the page returns to the top.
  - Respects `prefers-reduced-motion: reduce` (uses `"auto"` scroll behavior and disables CSS transitions/transforms).
  - Uses `requestAnimationFrame`, `ResizeObserver`, and direct `strokeDashoffset` DOM mutation via `ref` to avoid per-frame React re-renders; React state only updates when crossing the `300px` visibility threshold.
  - Cleans up `scroll`, `resize`, `ResizeObserver`, and pending animation frames on unmount or route change.

### Task 3 — Global Integration (`src/app/layout.tsx`, `src/features/admin/admin-shell.tsx`)
- Mounted `<ScrollToTop />` once in the root `RootLayout` (`src/app/layout.tsx`) so both `(storefront)` and `admin` routes share a single instance with zero duplicate buttons.
- Marked `AdminShell`'s desktop scroll container (`lg:h-dvh lg:overflow-y-auto`) with `data-scroll-container="main"` so `ScrollToTop` tracks the active admin scroll container on desktop (`>= lg`) and `window` on mobile/storefront.
- Positioned at bottom-right with mobile safe-area insets (`env(safe-area-inset-bottom)` / `env(safe-area-inset-right)`) and `z-30` — above page content and headers (`z-20`), below modal overlays (`z-50` admin drawer and native `<dialog>` top-layer `BagDrawer`), and opposite the bottom-left Next.js dev indicator.

---

## 2. Verification Results

### Automated Checks (run after final edit)
- `pnpm typecheck` (`tsc --noEmit`): **Passed**
- `pnpm lint` (`eslint .`): **Passed**
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** (66 test files, 326 tests)
- `pnpm build` (`next build`): **Passed** (all 55 static/dynamic routes built cleanly)

### Browser Visual Verification (`http://localhost:3000`)
Inspected via Chrome DevTools across:
- **Desktop**: `1366 × 768`, `1440 × 900`, `1920 × 1080`
- **Mobile**: `390 × 844`
- **Routes**: `/` (Home), `/products` (Catalog), `/admin/login` (Admin login)

Verified outcomes:
- **Console errors**: 0 console errors or warnings across `/`, `/products`, and `/admin/login`.
- **Horizontal overflow**: None observed on any tested viewport or route.
- **Scrollbar appearance**: Slim, rounded, muted olive-grey scrollbar on desktop; native scrolling preserved on mobile.
- **Back-to-Top button**:
  - Hidden at `scrollTop = 0` (`aria-hidden="true"`, `opacity: 0`), single DOM instance.
  - Appears after scrolling past `300px` at bottom-right (`~44 × 44px`), clear of the bottom-left Next.js dev indicator.
  - Circular gold progress ring updates smoothly from `0%` to `100%` at page bottom.
  - Clicking smoothly scrolls back to `scrollY = 0` and hides the button again.
  - `BagDrawer` (`1440 × 900`) opens cleanly above the button with no visual overlap or bleed-through.
