# FAZCCO — Post-Audit Fix 7A: Razorpay Claim Fencing & Provider Recovery Hardening Report

## 1. Summary

Closed all seven concurrency, fencing, receipt-lookup, and uncertain-outcome gaps identified in `FAZCCO_RAZORPAY_CONCURRENCY_VERIFICATION.md` without adding a database migration, new dependencies, or altering webhook/capture/refund/COD business logic.

---

## 2. Changes Implemented

### Part A — Per-Attempt Claim Ownership & Fencing (`src/features/payments/service.ts`)
- **Unique per-attempt ownership:** Every new or reclaimed attempt in `createRazorpayOrderForAppOrder()` generates a fresh `payments` row with a unique ULID `publicId` and a unique `failureReason` attempt token (`attempt:<ulid>` or `recover:<ulid>`).
- **Superseding stale/uncertain claims:** When an existing `pending` claim (`providerOrderId === null`) is stale (`updatedAt <= now - 30_000ms`) or marked `uncertain_provider_outcome`, the lock transaction explicitly marks the old row `status: "failed"`, `failureReason: "stale_claim_superseded"` and inserts a brand-new `pending` claim row for the recovery attempt.
- **Conditional fenced updates + `affectedRows` verification:** All post-network updates check:
  ```ts
  and(
    eq(payments.publicId, plan.claimPublicId),
    eq(payments.status, "pending"),
    eq(payments.failureReason, plan.attemptToken),
  )
  ```
  On completion, if `(upd?.affectedRows ?? 0) !== 1`, the request throws `ConflictError` and **never** returns its `providerOrderId` as a successful result. Late failures from a superseded attempt match zero rows and cannot mutate the newer attempt's row.

### Part B — Receipt Lookup Hardening (`src/lib/razorpay.ts` & `src/features/payments/service.ts`)
- `fetchRazorpayOrdersByReceipt()` now requests `count=100` and paginates with `skip` (bounded to 5 pages / 500 items) when more than 100 items exist.
- `selectBestRecoverableRazorpayOrder()` strictly validates:
  - `o.receipt === expected.orderNumber` (exact match)
  - `o.amount === expected.amountPaise`
  - `o.currency === expected.currency`
  - `o.status !== "paid"`
- Deterministic selection among multiple matching unpaid orders: prefers `status === "created"` over `"attempted"`, then newest `created_at` descending, then `id` descending.

### Part C — Uncertain Provider Outcome Handling (`src/features/payments/service.ts`)
- When `action === "recover_only"` (reclaiming a stale or `uncertain_provider_outcome` claim) and `fetchRazorpayOrdersByReceipt()` returns no matching unpaid order, `createRazorpayOrderForAppOrder()` **never blindly calls `createRazorpayOrder()`**.
- Instead, it preserves the uncertain claim (`status: "pending"`, `failureReason: "uncertain_provider_outcome"`) for subsequent receipt-lookup recovery/reconciliation and throws `RazorpayUncertainError` (HTTP `504`).
- Legitimate retries after confirmed `4xx` rejections (`RazorpayOrderRejectedError` -> `status: "failed"`, `failureReason: "provider_rejected"`) or genuinely failed payments (`status: "failed"`) continue to create a new Razorpay order cleanly.

---

## 3. Guarantees vs. Simulations & Code-Inspection Boundaries

### Database Concurrency Guarantees (Code Inspection + Schema/Transaction Architecture)
- `withTransaction()` (`src/lib/db/tx.ts`) runs `db.transaction()` with bounded retries on MySQL/TiDB deadlock and write-conflict errnos (`1213`, `1205`, `8002`, `9007`).
- `SELECT ... FOR UPDATE` locks the `orders` row inside the transaction while `payments` is inspected, superseded, or inserted, and commits before any Razorpay HTTP call.
- Fenced `UPDATE`s (`publicId` + `status = "pending"` + `attemptToken`) guarantee at the database level that at most one worker can transition a given claim row to `"created"`.

### Provider-Side Guarantees & Unavoidable Uncertainty
- Razorpay's `POST /v1/orders` API does not support a client-supplied idempotency key header, so if a request times out or is delayed in transit after leaving the server, Razorpay may or may not have created the order.
- Database fencing **alone** cannot prevent Razorpay from processing an already-sent HTTP request; however, refusing to blindly issue a second `POST /v1/orders` after an uncertain outcome and recovering via `GET /v1/orders?receipt=...&count=100` minimizes duplicate provider orders to the extent supported by Razorpay's API.

### Unit-Test Simulations (`src/features/payments/order-concurrency.test.ts`, `src/lib/razorpay.test.ts`)
- `order-concurrency.test.ts` uses an in-memory mutex-serialized DB adapter (`lockChain`) and mocked `createRazorpayOrder` / `fetchRazorpayOrdersByReceipt` to deterministically test:
  1. Concurrent requests for the same order (`ConflictError`, single provider call).
  2. Delayed R1 + R2 stale reclaim + R1 late completion (`R1` receives `ConflictError`, `R2`'s `created` row untouched).
  3. Delayed R1 late failure after R2 reclaim (`R2`'s pending claim untouched).
  4. Exact `receipt` validation, `paid` exclusion, `>10` items, and deterministic tie-breaking across multiple unpaid orders.
  5. Empty receipt lookup after uncertain outcome preserves `uncertain_provider_outcome` and does not call `createRazorpayOrder`.
  6. Confirmed 4xx rejection + retry, active order reuse, and customer/guest isolation.
- `razorpay.test.ts` mocks `globalThis.fetch` to verify `TimeoutError`, `408`/`429`/`5xx` -> `RazorpayUncertainError`, `400` -> `RazorpayOrderRejectedError`, and `count=100&skip=...` multi-page pagination.

### Verified Only by Code Inspection
- Live TiDB `SELECT ... FOR UPDATE` row-lock contention and `affectedRows` behavior under real multi-process load.
- Live Razorpay API responses and read-after-write consistency on `GET /v1/orders?receipt=...`.

---

## 4. Verification Results

Executed after the final edit:
- `pnpm typecheck` (`tsc --noEmit`): **Passed** (0 errors)
- `pnpm lint` (`eslint .`): **Passed** (0 errors)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 83 test files passed (83), 409 tests passed (409)
- `pnpm build` (`next build`): **Passed** (59/59 static pages generated, exit code 0)

---

## 5. Remaining Limitations

- If a `createRazorpayOrder` call truly fails to reach Razorpay *and* leaves an `uncertain_provider_outcome` claim (e.g., local DNS failure before TCP connect), automated retries on that same application order will continue to check `fetchRazorpayOrdersByReceipt` and return `504 RazorpayUncertainError` rather than risking a duplicate provider order; the customer can place a new checkout order if needed once the reservation expires.
- `fetchRazorpayOrdersByReceipt` bounds pagination to 5 pages (`500` orders per receipt) to protect serverless execution budgets.
