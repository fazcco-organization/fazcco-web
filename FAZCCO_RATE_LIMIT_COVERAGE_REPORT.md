# FAZCCO — Post-Audit Fix 5: API Rate-Limit Coverage Report

## 1. Summary

Added database-backed `enforceRateLimit()` protections to the three checkout/payment API endpoints identified in `FAZCCO_FINAL_PRODUCTION_READINESS_AUDIT.md`, plus two high-impact admin operational mutation endpoints, while preserving existing checkout retry ergonomics, Razorpay webhook processing, CSRF checks, RBAC, and standardized `429` / `503` error handling.

No database migrations, new dependencies, or paid services were introduced.

---

## 2. Endpoints Updated & Limits Selected

| Endpoint | Scope | Identifier Strategy | Limit | Window | Rationale |
| --- | --- | --- | --- | --- | --- |
| `POST /api/orders` | `order_create` | `u:${userId}` (authenticated) or `ip:${meta.ip ?? "anon"}` (guest) | 15 | 10 min | Prevents order/inventory-reservation spam while allowing legitimate checkout retries (mirrors `/api/checkout/quote` identifier pattern). |
| `POST /api/payments/razorpay/order` | `razorpay_order_create` | `u:${customer.id}` (authenticated) or `ip:${meta.ip ?? "anon"}` (guest) | 20 | 10 min | Protects Razorpay order creation against abuse while giving customers ample headroom for payment modal retries. |
| `POST /api/payments/razorpay/verify` | `razorpay_payment_verify` | `u:${customer.id}` (authenticated) or `ip:${meta.ip ?? "anon"}` (guest) | 30 | 10 min | Protects signature-verification and DB/API calls while accommodating legitimate client-side verification retries. |
| `PATCH /api/admin/orders/[orderNumber]/status` | `admin_order_status` | `admin.publicId` | 60 | 15 min | Protects high-impact order transition and inventory/email side effects against runaway or scripted admin mutations. |
| `POST /api/admin/inventory/[variantPublicId]/adjust` | `admin_inventory_adjust` | `admin.publicId` | 60 | 15 min | Protects direct stock adjustment mutations against accidental loops or abuse. |

### Identifier & Privacy Strategy

- `enforceRateLimit()` in `src/lib/auth/rate-limit.ts` hashes `(scope, identifier)` with `sha256Hex` before storing `bucketKey` in the `rate_limits` table.
- Raw customer IDs, admin `publicId`s, and client IP addresses are never persisted in plaintext in `rate_limits`.
- Rate limiting runs after `assertSameOrigin(req)` and `parseJsonBody(...)` so malformed/cross-origin requests are rejected immediately without consuming rate-limit budget.
- Exceeding a limit throws `RateLimitError`, which `handleApiError()` converts into HTTP `429` with `Retry-After` header and standardized `{ error: { code: "RATE_LIMITED", message } }`.
- Rate-limit storage unavailability throws `DatabaseUnavailableError`, which `handleApiError()` converts into HTTP `503` (`DATABASE_UNAVAILABLE`) without leaking internal database details.

---

## 3. Admin & Webhook Routes Reviewed

- **Already rate-limited before this fix:**
  - Customer auth routes (`/api/auth/login`, `/api/auth/register`, `/api/auth/forgot-password`, `/api/auth/reset-password`)
  - Admin auth (`/api/admin/auth/login`)
  - Storefront quote & contact & tracking (`/api/checkout/quote`, `/api/contact`, `/api/orders/track`)
  - Admin high-risk/high-cost routes (`/api/admin/orders/[orderNumber]/reconcile`, `recover`, `refund`, `/api/admin/customers/[id]`, `/api/admin/media`, `/api/admin/media/sign`, `/api/admin/settings`, `/api/admin/content/**`)
- **Intentionally left unthrottled:**
  - `POST /api/payments/razorpay/webhook`: Webhook delivery from Razorpay uses HMAC signature verification and idempotent lease handling; throttling webhook IPs could drop legitimate payment notifications.
  - Low-frequency admin CRUD routes (`products`, `categories`, `coupons`, `shipping`) and read-only `GET` endpoints were left unthrottled to avoid unnecessary friction during catalog management.

---

## 4. Files Changed

- `src/app/api/orders/route.ts`
- `src/app/api/payments/razorpay/order/route.ts`
- `src/app/api/payments/razorpay/verify/route.ts`
- `src/app/api/admin/orders/[orderNumber]/status/route.ts`
- `src/app/api/admin/inventory/[variantPublicId]/adjust/route.ts`
- `src/app/api/payments/razorpay/rate-limit.test.ts` (new unit tests)
- `src/app/api/orders/route.test.ts` (mocked `@/lib/auth/rate-limit`)
- `src/app/api/account/account-routes.test.ts` (mocked `@/lib/auth/rate-limit`)
- `src/app/api/admin/orders/route.test.ts` (mocked `@/lib/auth/rate-limit`)
- `src/app/api/admin/inventory/route.test.ts` (mocked `@/lib/auth/rate-limit`)

---

## 5. Verification Results

Executed after the final edit:

- `pnpm typecheck` (`tsc --noEmit`): **Passed** (0 errors)
- `pnpm lint` (`eslint .`): **Passed** (0 errors)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 80 test files passed (80), 395 tests passed (395), including `src/app/api/payments/razorpay/rate-limit.test.ts` (4 tests):
  - `POST /api/orders` uses `u:<id>` for authenticated customers and `ip:<ip>` for guests
  - Returns `429` with `Retry-After` and `RATE_LIMITED` when exceeded
  - Allows Razorpay order creation and verification retries within limits and blocks excess
  - Maps rate-limit storage `DatabaseUnavailableError` to `503 DATABASE_UNAVAILABLE` without leaking internals
- `pnpm build` (`next build`): **Passed** (59/59 static pages generated, exit code 0)

---

## 6. Remaining Gaps

- Guest flows sharing a NAT/carrier IP share the `ip:<ip>` bucket (`15` orders / `20` Razorpay orders / `30` verifications per 10 minutes), which is standard for IP-keyed guest rate limiting and sized to avoid impacting normal shoppers.
- Low-frequency admin CRUD routes (`products`, `categories`, `coupons`, `shipping`) remain protected by admin session auth, RBAC, CSRF, and audit logging without rate limiting.
