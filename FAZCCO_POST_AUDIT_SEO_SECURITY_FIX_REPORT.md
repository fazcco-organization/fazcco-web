# FAZCCO — Post-Audit Fix 2: Legal Noindex & JSON-LD Security Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** Prevent search indexing of unpublished/unavailable legal policy pages (`robots: { index: false, follow: true }`) and escape `<` as `\u003c` in Organization JSON-LD.

---

## 1. Files Changed

| File | Change |
|---|---|
| [legal-page.tsx](file:///d:/FEDONIX/fazcco/src/features/pages/legal-page.tsx) | Updated `legalMetadata()` to return `robots: { index: false, follow: true }` when `getPublishedCmsPageBySlug(slug)` returns `"not_published"` or `"unavailable"`, while preserving canonical URLs and normal indexing when published |
| [layout.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/layout.tsx) | Updated `Organization` JSON-LD serialization to `JSON.stringify(organizationLd).replace(/</g, "\\u003c")`, matching the safe pattern in `products/[slug]/page.tsx` |
| [legal-seo.test.ts](file:///d:/FEDONIX/fazcco/src/features/pages/legal-seo.test.ts) | Added unit tests verifying `legalMetadata()` `noindex` for unpublished/unavailable pages, normal indexing for published pages, and `<` escaping + valid JSON output in `StorefrontLayout` |

---

## 2. Behavior Summary

- **Unpublished / Unavailable Legal Pages:** `legalMetadata()` returns `robots: { index: false, follow: true }` alongside `alternates: { canonical: "/<slug>" }`. Draft legal pages remain unpublished (`isPublished: false`) and are never exposed.
- **Published Legal Pages:** `legalMetadata()` returns `title`, `description`, and `alternates.canonical` without `robots.index = false`, preserving normal search indexing.
- **Organization JSON-LD:** Any `<` character inside `store_profile` fields is serialized as `\u003c`, preventing `</script>` breakout while remaining valid JSON-LD.

---

## 3. Verification Results

All checks ran after the final edit and passed:
- `pnpm typecheck` (`tsc --noEmit`): **Passed**
- `pnpm lint` (`eslint .`): **Passed**
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **78 test files passed, 388 tests passed** (including `src/features/pages/legal-seo.test.ts`)
- `pnpm build` (`next build`): **Passed** (58 routes compiled)
