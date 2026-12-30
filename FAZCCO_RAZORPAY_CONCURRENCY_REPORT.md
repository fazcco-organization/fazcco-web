# FAZCCO — Post-Audit Fix 7: Concurrent Razorpay Order Creation Protection Report

## 1. Root Cause & Race Scenario

Previously, `createRazorpayOrderForAppOrder()` in `src/features/payments/service.ts` read the `orders` row and `payments` rows without locking, called `createRazorpayOrder()` over HTTPS, and then inserted a `payments` row.

When two concurrent requests arrived for the same `orderNumber` before any `payments` row existed (or after a failed payment):
1. Both requests read `existingPayments = []` concurrently.
2. Both requests called Razorpay `POST /v1/orders`, creating two distinct Razorpay orders (`order_A` and `order_B`) for the same application order.
3. Both inserted separate `payments` rows, leaving conflicting active provider orders.

---

## 2. Locking & Claim Strategy

Implemented a short-transaction `SELECT ... FOR UPDATE` + claim/lease pattern using the existing `orders` and `payments` tables (no database migration required):

1. **Short Lock Transaction (`withTransaction`):**
   - Locks the application `orders` row with `.for("update")` inside `createRazorpayOrderForAppOrder()`.
   - Re-reads `orders` state (`paymentStatus`, `status`, `reservationExpiresAt`) and verifies ownership (`userId` or `trackingTokenHash`).
   - Reads the latest `payments` row (`provider = "razorpay"`) inside the lock:
     - **Active provider order exists** (`providerOrderId` non-null, `status` in `["created", "pending"]`, matching `amountPaise` and `currency`): returns it immediately (`action: "reuse"`).
     - **Fresh in-flight claim exists** (`providerOrderId === null`, `status === "pending"`, `failureReason !== "uncertain_provider_outcome"`, `updatedAt > now - 30_000ms`): throws `ConflictError` (`409`) immediately without calling Razorpay.
     - **Stale claim (`updatedAt <= now - 30_000ms`) or prior `uncertain_provider_outcome`**: updates `failureReason = "reclaiming_uncertain"` and `updatedAt = now`, returning `action: "recover_or_create"`.
     - **No active/in-flight row (or prior `"failed"` row)**: inserts a `payments` claim row with `providerOrderId: null`, `status: "pending"`, returning `action: "create"`.
   - Releases the database transaction **before** making any Razorpay network request.

2. **Provider Interaction Outside the Transaction:**
   - For `recover_or_create`, calls `fetchRazorpayOrdersByReceipt(order.orderNumber)` (`GET /v1/orders?receipt=...`) first. If a matching active Razorpay order (`amount === totalPaise`, `currency`, `status !== "paid"`) already exists upstream, it is attached to the claim row (`status: "created"`, `providerOrderId`) without creating a duplicate.
   - Otherwise calls `createRazorpayOrder(...)` and updates the claim row to `status: "created"` with `providerOrderId`.

---

## 3. Provider Timeout & Retry Handling

- Updated `createRazorpayOrder()` and added `fetchRazorpayOrdersByReceipt()` in `src/lib/razorpay.ts`:
  - Network errors, `AbortSignal.timeout(15_000)` timeouts, `408`, `429`, and `5xx` responses throw `RazorpayUncertainError` (`504`).
  - Confirmed `4xx` rejections from Razorpay throw `RazorpayOrderRejectedError` (`409`).
- When `createRazorpayOrderForAppOrder()` catches `RazorpayOrderRejectedError`, it marks the claim `status: "failed"` (`failureReason: "provider_rejected"`), allowing an immediate clean retry.
- When it catches `RazorpayUncertainError` (or any unexpected error), it keeps `status: "pending"` and `providerOrderId: null` with `failureReason: "uncertain_provider_outcome"`, so the next retry checks `fetchRazorpayOrdersByReceipt()` instead of blindly creating a second Razorpay order.

---

## 4. Files Changed

- `src/lib/razorpay.ts` — Added `RazorpayOrderRejectedError`, `fetchRazorpayOrdersByReceipt()`, and explicit timeout/network/5xx -> `RazorpayUncertainError` classification in `createRazorpayOrder()`.
- `src/features/payments/service.ts` — Refactored `createRazorpayOrderForAppOrder()` to use `SELECT ... FOR UPDATE` on `orders` + `payments` claim/lease + receipt-lookup recovery.
- `src/features/payments/order-concurrency.test.ts` — Added unit tests covering concurrent requests, active order reuse, confirmed 4xx failure + retry, uncertain timeout recovery via receipt lookup, stale claim recovery, and customer/guest order isolation.

---

## 5. Verification Results

Executed after the final edit:

- `pnpm typecheck` (`tsc --noEmit`): **Passed** (0 errors)
- `pnpm lint` (`eslint .`): **Passed** (0 errors)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 82 test files passed (82), 406 tests passed (406), including all 6 tests in `src/features/payments/order-concurrency.test.ts` and all existing payment webhook/capture/recovery tests.
- `pnpm build` (`next build`): **Passed** (59/59 static pages generated, exit code 0)

---

## 6. Remaining Limitations

- Concurrency tests use a mutex-serialized in-memory DB adapter to simulate `SELECT ... FOR UPDATE` row locking; live TiDB lock behavior is consistent with the existing `withTransaction` + `.for("update")` pattern used across `src/features/payments/service.ts` and `src/features/orders/admin-service.ts`.
- If Razorpay returns an older uncaptured order for the same `receipt` during `recover_or_create`, `fetchRazorpayOrdersByReceipt()` matches on `amount`, `currency`, and `status !== "paid"`.
