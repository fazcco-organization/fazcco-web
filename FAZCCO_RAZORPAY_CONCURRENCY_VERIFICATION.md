# FAZCCO — Post-Audit Fix 7: Read-Only Concurrency & Recovery Verification

## Overall Assessment

| Area | Status | Summary |
| --- | --- | --- |
| 1. Stale Claim Race & Fencing | **FAIL / NEEDS ATTENTION** | Reclaiming a stale claim reuses the same `payments.publicId` without a fencing token or `updatedAt`/`failureReason` guard on the post-network `UPDATE`, allowing a delayed first request to overwrite or race with the reclaiming request. |
| 2. Provider Timeout & Error Classification | **PASS** (classification) / **NEEDS ATTENTION** (late write fencing) | `AbortSignal.timeout(15_000)`, network errors, `408`, `429`, and `5xx` are properly classified as `RazorpayUncertainError`. Late writes are blocked once `status !== "pending"`, but can still race while a reclaimed claim is `"pending"`. |
| 3. Receipt Lookup | **NEEDS ATTENTION** | Uses `GET /v1/orders?receipt=...` with `amount`, `currency`, and `status !== "paid"` checks, but lacks explicit `count=100`/pagination and could theoretically miss an order under upstream read lag or pick an older non-paid order if ordering changes. |
| 4. Database Concurrency | **PASS** | `SELECT ... FOR UPDATE` on `orders` runs inside a real `withTransaction` (`db.transaction`) with TiDB write-conflict retries, and the lock is released before any Razorpay HTTP call. |
| 5. Test Coverage | **NEEDS ATTENTION** | Core happy-path concurrency, reuse, 4xx retry, timeout recovery, stale recovery, and isolation are tested against an in-memory mutex DB, but the delayed-R1-vs-R2 stale-claim fencing race and `src/lib/razorpay.ts` `fetch` timeout/status branches are not unit-tested. |

**Follow-up implementation recommended:** **Yes** — add claim fencing (either a fresh `publicId` / `failureReason` + `updatedAt` check in the post-network `WHERE` clause, or rotating `publicId`/marking the stale claim superseded) so a delayed original request can never mutate a reclaimed claim or return an unpersisted `razorpayOrderId`.

---

## 1. Stale Claim Race & Claim Fencing

**Status:** **FAIL / NEEDS ATTENTION**

### Code References
- Lease window: `src/features/payments/service.ts:74` (`ORDER_CLAIM_LEASE_MS = 30_000`)
- Stale claim reclaim: `src/features/payments/service.ts:174-201`
- Post-network `UPDATE` on success: `src/features/payments/service.ts:253-261`
- Post-network `UPDATE` on `RazorpayOrderRejectedError` / uncertain error: `src/features/payments/service.ts:272-290`

### Concrete Race Scenario
1. Request **R1** acquires the `FOR UPDATE` lock, inserts a `payments` claim (`publicId = "claim_1"`, `status = "pending"`, `providerOrderId = null`, `updatedAt = T0`), and releases the DB lock.
2. R1 is delayed > `30_000ms` (e.g., slow TCP/TLS handshake or runtime pause before `AbortSignal.timeout(15_000)` completes).
3. At `T0 + 31s`, Request **R2** enters `withTransaction`, sees `existing.publicId === "claim_1"` is stale, updates `failureReason = "reclaiming_uncertain"` and `updatedAt = T0 + 31s`, and returns **`claimPublicId: existing.publicId` (`"claim_1"`)** (`service.ts:193`).
4. Both **R1** and **R2** now hold `plan.claimPublicId === "claim_1"`:
   - **Duplicate provider orders:** If R2's `fetchRazorpayOrdersByReceipt()` runs before R1's `POST /v1/orders` completes on Razorpay, R2 receives `[]` and calls `createRazorpayOrder()`, creating `order_rzp_2` while R1 creates `order_rzp_1`.
   - **Missing fencing token on `UPDATE`:** Both R1 and R2 execute:
     ```ts
     .where(and(eq(payments.publicId, plan.claimPublicId), eq(payments.status, "pending")))
     ```
     Because `publicId` was reused and neither `updatedAt` nor a per-attempt token/state is checked in the `WHERE` clause:
     - Whichever request writes first transitions `status` to `"created"` and persists its `providerOrderId`.
     - The other request gets `affectedRows === 0` (silently ignored by `await db.update(...)`) and **still returns its different `razorpayOrderId` to the client**, which does not match the `payments` row in the DB (causing subsequent `verifyRazorpayPaymentForOrder` to fail).
   - **Failure-path interference:** If R1 fails with `RazorpayOrderRejectedError` or `RazorpayUncertainError` while R2 is still in flight (`status === "pending"`), R1's `catch` block (`service.ts:272-290`) matches `publicId = "claim_1"` AND `status = "pending"` and overwrites R2's `"reclaiming_uncertain"` row to `"failed"` or `"uncertain_provider_outcome"`.

---

## 2. Provider Timeout & Error Classification

**Status:** **PASS** (classification) / **NEEDS ATTENTION** (late-write fencing on reclaimed pending claims)

### Code References
- `createRazorpayOrder`: `src/lib/razorpay.ts:69-100`
- `fetchRazorpayOrdersByReceipt`: `src/lib/razorpay.ts:103-130`
- `RazorpayUncertainError` / `RazorpayOrderRejectedError`: `src/lib/razorpay.ts:38-55`

### Verified Behavior
- **Timeout signal:** Both `createRazorpayOrder` (`razorpay.ts:80`) and `fetchRazorpayOrdersByReceipt` (`razorpay.ts:112`) pass `signal: AbortSignal.timeout(15_000)`.
- **Uncertain classification:** Any thrown `fetch` error (network error or `TimeoutError`/`AbortError`) is caught and thrown as `RazorpayUncertainError` (`504`). Non-OK responses with `res.status >= 500 || res.status === 408 || res.status === 429` also throw `RazorpayUncertainError` (`razorpay.ts:93-95`, `121-123`).
- **Confirmed rejection:** Other `4xx` responses in `createRazorpayOrder` throw `RazorpayOrderRejectedError` (`409`, `razorpay.ts:96`), which marks the claim `status: "failed"` (`service.ts:273-280`).
- **Late provider response protection:** Once a `payments` row reaches `"created"`, `"captured"`, `"failed"`, or `"refunded"`, `eq(payments.status, "pending")` blocks a late response from overwriting it. However, while a reclaimed claim is still `"pending"`, a late R1 response can still collide with R2 as noted in Area 1.

---

## 3. Receipt Lookup

**Status:** **NEEDS ATTENTION**

### Code References
- `fetchRazorpayOrdersByReceipt`: `src/lib/razorpay.ts:103-130`
- Recovery matching: `src/features/payments/service.ts:234-242`

### Verified Behavior
- **Endpoint & shape:** Calls `GET https://api.razorpay.com/v1/orders?receipt=${encodeURIComponent(receipt)}` and parses `{ items?: RazorpayOrderResponse[] }`.
- **Pagination:** Does not pass `count=100` or paginate (`skip`). Razorpay defaults to `count=10`, which is sufficient for normal single-order retries (< 10 orders per receipt) but would miss older items if > 10 orders existed for one receipt.
- **Matching criteria:** `existingProviderOrders.find((o) => o.amount === plan.amountPaise && o.currency === plan.currency && o.status !== "paid")` (`service.ts:236-238`).
  - Correctly verifies `amount`, `currency`, and excludes `"paid"` orders.
  - Note: `receipt` is filtered server-side by Razorpay via `?receipt=...`, though `o.receipt === plan.orderNumber` is not re-asserted client-side.
- **Multiple matching orders:** `find(...)` selects the first matching element in `items` (Razorpay returns newest-first by default). If an earlier `"attempted"` order and a newer `"created"` order both exist, whichever appears first in `items` is selected.
- **Immediate creation visibility:** If Razorpay created an order just as a timeout occurred, `fetchRazorpayOrdersByReceipt` normally returns it, though brief upstream read-replica lag could return `[]` and cause a second order to be created.

---

## 4. Database Concurrency

**Status:** **PASS**

### Code References
- Transaction wrapper: `src/lib/db/tx.ts:36-49` (`runWithTransaction`)
- Lock & claim transaction: `src/features/payments/service.ts:115-221`

### Verified Behavior
- `withTransaction` executes `db.transaction(fn)` with up to 3 retries on MySQL/TiDB deadlock/write-conflict errnos (`1213`, `1205`, `8002`, `9007`).
- Inside `withTransaction`, `tx.select().from(orders).where(eq(orders.orderNumber, normalizedOrderNumber)).limit(1)` invokes `.for("update")` (`service.ts:116-120`), acquiring a row-level exclusive lock on the `orders` row in TiDB/InnoDB.
- The lock is held while `payments` is read and the claim row is inserted or updated (`service.ts:137-218`), and the transaction commits/releases **before** `fetchRazorpayOrdersByReceipt` or `createRazorpayOrder` is called (`service.ts:234-251`).
- **Simulation vs Live TiDB:** `src/features/payments/order-concurrency.test.ts` (`lines 114-125`) uses a JS `lockChain` promise mutex to simulate row locking; real TiDB `SELECT ... FOR UPDATE` behavior is established by code inspection of `service.ts` and `tx.ts`, not live TiDB integration tests.

---

## 5. Test Coverage

**Status:** **NEEDS ATTENTION**

### Code References
- `src/features/payments/order-concurrency.test.ts:169-319`

### Tested via Unit Tests (In-Memory Mutex DB + Mocked `@/lib/razorpay`)
- Two concurrent requests for the same order -> second throws `ConflictError`, `createRazorpayOrder` called once (`lines 169-197`).
- Active Razorpay order reuse (`lines 199-214`).
- Confirmed 4xx rejection (`RazorpayOrderRejectedError`) -> marked `failed`, subsequent retry succeeds (`lines 216-235`).
- Uncertain timeout (`RazorpayUncertainError`) -> marked `uncertain_provider_outcome`, next retry recovers existing order via `fetchRazorpayOrdersByReceipt` without calling `createRazorpayOrder` (`lines 237-259`).
- Stale claim recovery when upstream returns `[]` (`lines 261-290`).
- Customer/guest order isolation & unauthorized access (`lines 292-319`).

### Established Only via Code Inspection (Not Tested)
- **Delayed R1 finishing after R2 reclaims a stale claim** (would expose the missing fencing token in Area 1).
- **Direct HTTP/timeout behavior of `createRazorpayOrder` and `fetchRazorpayOrdersByReceipt`** in `src/lib/razorpay.ts` (`AbortSignal.timeout(15_000)`, `408`, `429`, `5xx`, `4xx` branching), because `@/lib/razorpay` network functions are mocked in `order-concurrency.test.ts`.
- **Live TiDB `SELECT ... FOR UPDATE` locking and `affectedRows === 0` behavior** under real database concurrency.

---

## Recommended Follow-Up

A small follow-up fix is recommended to close **Area 1 (Stale Claim Fencing)** and **Area 3 (Receipt Lookup)**:
1. **Fence each claim attempt:** When reclaiming a stale claim, generate a fresh `claimToken` (or mark the old row `status = "failed", failureReason = "stale_claim_superseded"` and insert a new `pending` claim with a new `publicId`, OR include `updatedAt === claimTimestamp` / `failureReason` in the post-network `UPDATE ... WHERE` and check `affectedRows === 1`). If `affectedRows === 0`, re-read the winning `payments` row inside a short transaction instead of returning an unpersisted `razorpayOrderId`.
2. **Harden receipt lookup:** Pass `&count=100` and verify `o.receipt === plan.orderNumber` in `fetchRazorpayOrdersByReceipt` matching.
3. **Add unit tests** for delayed-R1-after-R2-reclaim fencing and `src/lib/razorpay.ts` `408`/`429`/`5xx`/`TimeoutError` classification.
