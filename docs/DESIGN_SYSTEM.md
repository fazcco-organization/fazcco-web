# FAZCCO — Design System (extracted from `src/App.tsx` and `src/index.css`)

All values below are taken from the supplied code, not invented.

## Colour

| Token | Value | Use |
|---|---|---|
| `paper` | `#f8f4eb` | Page background, drawers, badges |
| `ink` | `#29271d` | Body text, borders at low opacity (`ink/15`, `ink/30`) |
| `olive` | `#3f4330` | Primary buttons, outline borders (`olive/35`), eyebrows |
| `gold` | `#a36c17` | Butterfly logo on inner pages |
| Home surface | `#eeece7` | Home page text colour is `olive` here |
| Catalog surface | `#f0e9db` | Catalog section background |
| Footer | `#deded4` | Footer background (text `olive`) |
| Card tile | `#eeebe4` | Recommended-shelf cards, light pill buttons |
| Brown bands | `#633c29`, `#62452e`, `#75523e` + overlays `#311a10/55`, `#2e2015/55` | Photo bands (ingredients, recommended, hero fallback) |
| Ghost green | `#626b55`, `#a0a58f` | Large editorial type "Gentle care.", "new" |
| Image fallback | `#695640` | Failed image tile |
| Hover dark | `#292e21` / `ink` | Button hover |

## Typography

| Role | Font | Notes |
|---|---|---|
| Body/UI | DM Sans 400/500/600/700 | `font-sans` |
| Product names, page H1, drawer title | Playfair Display 400/500/600 (+italic 400) | `font-display` |
| Editorial headings, wordmark, big ghost type | Bodoni Moda 400 | `font-editorial`, tight tracking `-.09em` for the wordmark |

- Editorial heading: `clamp(1.8rem, 3.6vw, 3.5rem)`, weight 500, leading `.98`, tracking `-.055em`.
- Catalog H1: `clamp(2.6rem, 5vw, 4.8rem)`, leading 1, tracking `-.045em`.
- Eyebrow: `text-sm`, semibold, uppercase, tracking `.2em`.
- Body copy: `text-sm` (mobile) → `lg:text-base`, leading `1.45`.
- Product card name: `font-display text-xl`.

Fonts are currently loaded via a render-blocking Google Fonts `@import`; the Next.js build will self-host them with `next/font`.

## Layout, spacing, shape

- Inner page frame: `max-w-[1440px]`, `px-5 sm:px-10 lg:px-[6%]`.
- Home "editorial inset": `px-[8.3%]` (`px-5` below `sm`). Home uses percentage padding so it scales proportionally.
- Corners: **square** for images/cards/buttons by default; **pill** (`rounded-full`) for editorial buttons, filter pills, shelf arrows, ingredient chips; the home header is `rounded-[clamp(13px,2vw,29px)]`.
- Shadows: almost none (`shadow-lg` only on the mobile nav panel). Depth comes from overlays and `backdrop-blur-md`.
- Touch targets: 44px (`min-h-11`, `size-11`) everywhere; primary buttons `min-h-12`.

## Components

- **Buttons**: base `inline-flex min-h-12 gap-3 px-6 py-3 text-sm font-semibold`. Variants: solid (`bg-olive text-white hover:bg-ink`), outline (`border-olive/35`, fills olive on hover), editorial pill (`rounded-full bg-olive`), light pill (`bg-[#eeebe4] text-olive`), disabled (`bg-[#e5dcc9]`).
- **Product card**: square image tile (aspect from 320×290 art), top-left paper tag with routine step (uppercase, tracking-widest), bottom-right 44px round arrow, name, size + price row, full-width outline "Add to bag +". Hover: image scale 1.04 (motion-safe).
- **Quantity stepper**: bordered group, 44px buttons, `tabular-nums`, max 99.
- **Bag drawer**: `dialog`, right aligned, max 470px, backdrop `black/55`.
- **Header (home)**: absolute, inset 8.3% (12px on mobile), border `white/40`, `bg-[#47352b]/55`, blur. **Header (inner)**: solid paper, bottom border `ink/15`, 3-column grid (menu / nav+logo / bag).
- **Logo**: custom butterfly SVG path (see `wing` in `App.tsx`) + "fazcco" Bodoni wordmark. Must be extracted to a shared component.
- **Focus**: 2px currentColor outline, 2px offset. Reduced-motion is respected globally.

## Imagery

Editorial photography is in `public/images` and is reused as-is. Aspect ratios used: hero `8/5` (mobile `1.1`), story `1.12–1.16`, editorial portraits `.76`, wide strips `1.85–2.15`.

Products currently have **no photographs**; the SVG packaging illustration is the design's product visual. See `ARCHITECTURE.md` for how this is reconciled with Cloudinary images.

## Missing-page rules

New pages (checkout, account, admin) use: `paper` background, Playfair headings, DM Sans UI, olive solid/outline buttons, square inputs with `border-ink/30`, 44px+ controls, the inner header/footer and the same frame width. No new colours or radii.
