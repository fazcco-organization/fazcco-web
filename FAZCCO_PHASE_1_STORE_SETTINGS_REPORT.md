# FAZCCO — Phase 1: Official Business Information & Admin Settings Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** Centralized `store_profile` in `site_settings`, `getStoreProfile()`, `/admin/settings` UI, `/api/admin/settings` API, storefront/email/JSON-LD integration.

---

## 1. Summary of Changes

FAZCCO's official business details (`https://www.fazcco.com`, `FAZCCO`, `info@fazcco.com`, `+91 9645117229`, `Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India`, and `https://maps.app.goo.gl/y3npFe5oULpC1cbE8`) are now centrally stored in `site_settings` (`key = "store_profile"`) and editable through `/admin/settings`, with optional fields (`whatsapp`, `supportHours`, `socialLinks`, `gstin`) kept `null` until supplied.

### Changed & Created Files

| File | Purpose |
|---|---|
| [store-profile.ts](file:///d:/FEDONIX/fazcco/src/features/settings/store-profile.ts) | `StoreProfile` type, `DEFAULT_STORE_PROFILE`, `storeProfileInputSchema` (Zod), `parseStoreProfileJson()` (with legacy `null`-field fallback), `formatPhoneHref()`, `formatWhatsappHref()` |
| [service.ts](file:///d:/FEDONIX/fazcco/src/features/settings/service.ts) | Server-only `getStoreProfile()` (cached via `unstable_cache` with tag `store-profile`), `readStoreProfileUncached()` (graceful DB-unavailable fallback), `getAdminStoreProfile()`, `updateStoreProfile()` (transactional upsert + `audit_logs` + `revalidateTag`/`revalidatePath`) |
| [system.seed.ts](file:///d:/FEDONIX/fazcco/scripts/seed/data/system.seed.ts) | Updated `INITIAL_SITE_SETTINGS` `store_profile` to confirmed official defaults with optional fields `null`; `01-system.ts` remains idempotent and never overwrites existing DB settings |
| [route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/settings/route.ts) | `GET` and `PATCH` `/api/admin/settings` enforcing `settings:write`, `assertSameOrigin`, `enforceRateLimit`, Zod validation, and audit logging |
| [store-profile-editor.tsx](file:///d:/FEDONIX/fazcco/src/features/settings/components/store-profile-editor.tsx) | Responsive Store Profile editor with dirty-state tracking (`beforeunload` guard), field/server error display, loading/success states, and live Contact Card preview |
| [page.tsx](file:///d:/FEDONIX/fazcco/src/app/admin/(protected)/settings/page.tsx) | Protected `/admin/settings` page (`settings:write` RBAC check + DB-unavailable handling) |
| [[section]/page.tsx](file:///d:/FEDONIX/fazcco/src/app/admin/(protected)/[section]/page.tsx) | Excluded `"settings"` from placeholder `generateStaticParams()` |
| [page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/contact/page.tsx) | Displays `getStoreProfile()` email (`mailto:`), phone (`tel:`), optional WhatsApp/hours, address, and accessible Google Maps link |
| [site-footer.tsx](file:///d:/FEDONIX/fazcco/src/components/layout/site-footer.tsx) | Async Server Component rendering `getStoreProfile()` tagline, Customer Care email/phone/address/Google Maps link, and optional social links |
| [layout.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/layout.tsx) | Injects `Organization` JSON-LD (`name`, `url`, `email`, `telephone`, `PostalAddress`, `hasMap`, optional `sameAs`) from `getStoreProfile()` |
| [failed/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/checkout/failed/page.tsx) | Displays support email and phone from `getStoreProfile()` on failed payment |
| [pending/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/checkout/pending/page.tsx) | Displays support email and phone from `getStoreProfile()` on pending payment |
| [forgot-password/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/forgot-password/page.tsx) | Displays support email and phone from `getStoreProfile()` alongside `/contact` CTA |
| [order-email-templates.ts](file:///d:/FEDONIX/fazcco/src/features/notifications/order-email-templates.ts) | Renders store name, support email, phone, address, and website URL in the order email footer |
| [order-emails.ts](file:///d:/FEDONIX/fazcco/src/features/notifications/order-emails.ts) | Passes `getStoreProfile()` into `OrderEmailPayload` when building order notification emails |
| [store-profile.test.ts](file:///d:/FEDONIX/fazcco/src/features/settings/store-profile.test.ts) | Unit tests for defaults, legacy migration, Zod validation, DB-unavailable fallback, and order email rendering |
| [route.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/settings/route.test.ts) | API tests for 401/403/400/200, CSRF, permission enforcement, and valid `PATCH` updates |
| [seed.test.ts](file:///d:/FEDONIX/fazcco/scripts/seed/seed.test.ts) | Updated seed assertion for confirmed `store_profile` defaults |

---

## 2. Database Changes

- **No schema migration required.** Reused existing `site_settings` (`key = "store_profile"`) and `audit_logs` tables.
- **Preserved keys:** `tax_config` and all other `site_settings` keys are untouched by both `updateStoreProfile()` and `seedSystem()`.
- **Backwards compatibility:** `parseStoreProfileJson()` safely migrates older `store_profile` JSON payloads (e.g. `name` + `null` contact fields) by falling back to `DEFAULT_STORE_PROFILE` for required official fields.

---

## 3. API Behavior & Security

- **`GET /api/admin/settings`**: Requires `settings:write`; returns `{ profile, updatedAt, updatedByAdminName, isPersisted }`.
- **`PATCH /api/admin/settings`**:
  - Enforces `assertSameOrigin(req)` (403 on cross-origin).
  - Enforces `requireAdminPermission("settings:write")` (401 unauthenticated, 403 unauthorized).
  - Enforces rate limiting (`admin_store_profile`, 30 req / 15 min per admin).
  - Validates all fields via `storeProfileInputSchema` (rejects invalid URLs, emails, phones, and GSTINs with 400).
  - Records `settings.store_profile.update` in `audit_logs` inside the same DB transaction.
  - Calls `revalidateTag("store-profile", { expire: 0 })` and `revalidatePath` on `"/"` (`"layout"`), `"/contact"`, and `"/forgot-password"`.

---

## 4. Automated Verification

All checks ran after the final edit and passed:
- `pnpm typecheck` (`tsc --noEmit`): **Passed**
- `pnpm lint` (`eslint .`): **Passed**
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **68 test files passed, 341 tests passed** (including all existing checkout, Razorpay, COD, order email, and seed tests, plus new `store-profile.test.ts` and `api/admin/settings/route.test.ts`)
- `pnpm build` (`next build`): **Passed** (55 static/dynamic routes compiled cleanly)

---

## 5. Browser Verification

Verified on `http://localhost:3000` in Chrome:
- **`/contact`:** Verified `info@fazcco.com` (`mailto:`), `+91 9645117229` (`tel:`), `Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India`, and `View on Google Maps` (`https://maps.app.goo.gl/y3npFe5oULpC1cbE8`).
- **Footer:** Verified `CUSTOMER CARE` section displays `info@fazcco.com`, `+91 9645117229`, full Kerala address, and `Directions on Google Maps`.
- **`/admin/settings`:** Verified authenticated Super Admin view, pre-populated fields, `Saved in database` / `Up to date` status, Live Preview card, and mobile responsiveness at `390×844`.
