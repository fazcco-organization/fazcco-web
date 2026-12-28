# FAZCCO — Read-Only `payment_events` Audit (`status = 'received'`)

**Date:** 2026-12-28  
**Database:** `fazcco-web-db` (strict read-only inspection; zero writes, zero webhook replays, zero Razorpay API calls)  
**Total `payment_events` Rows:** `18` (`received: 16`, `processed: 2`)  

---

## Executive Findings

1. **Historical Unmatched Test/External Webhooks:** All **16** `status = 'received'` records were created on **2026-12-25** (`08:16:59Z`–`13:57:25Z`, 8 pairs of `order.paid` + `payment.captured`). None of them match any `payments` or `orders` row in `fazcco-web-db` (`linkedPaymentId = null`, `linkedOrderId = null`, `matchedPaymentInternalId = null`, `matchedOrderInternalId = null`). Under the pre-Stage 1 webhook handler, unmatched `provider_order_id`s exited early without stamping `processed_at`, so Stage 1's backfill (`WHERE processed_at IS NOT NULL`) left them as `status = 'received'`.
2. **No Unprocessed Payments or Refunds for Existing Orders:** None of the 16 records belong to any order or payment in `fazcco-web-db`. The sole payment in `fazcco-web-db` (`payments.id = 1`, `orders.id = 30001`) is already `captured` / `paid` / `confirmed`, covered by the 2 `processed` events (`2745364`, `2745365`).
3. **Stage 3 Reconciliation Impact:** `reconcilePaymentsDaily()` ([src/features/payments/service.ts:1658-1676](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1658-L1676)) only queries `status = 'failed'` (`attempts < 5`) or expired `status = 'processing'` leases. These 16 `status = 'received'` rows will **not** be picked up by the daily cron and will consume zero Razorpay API calls or TiDB reconciliation budget.

---

## Anonymized Event-by-Event Summary (Internal IDs Only)

| Internal `id` | `event_type` | `status` | `attempts` | `locked_at` | `last_error` | `processed_at` | `created_at` (UTC) | Payload Entity (`status`, `amount_paise`) | Matched Internal Payment / Order |
|---:|---|---|---:|---|---|---|---|---|---|
| `1` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T08:16:59.861Z` | `payment` (`captured`, `234900`) | None (`NULL` / `NULL`) |
| `2` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T08:17:00.553Z` | `payment` (`captured`, `234900`) | None (`NULL` / `NULL`) |
| `275331` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T08:25:03.338Z` | `payment` (`captured`, `96700`) | None (`NULL` / `NULL`) |
| `275332` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T08:25:03.419Z` | `payment` (`captured`, `96700`) | None (`NULL` / `NULL`) |
| `636269` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T08:40:22.102Z` | `payment` (`captured`, `1519500`) | None (`NULL` / `NULL`) |
| `636270` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T08:40:22.292Z` | `payment` (`captured`, `1519500`) | None (`NULL` / `NULL`) |
| `1045483` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T09:23:36.433Z` | `payment` (`captured`, `349900`) | None (`NULL` / `NULL`) |
| `1045484` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T09:23:36.434Z` | `payment` (`captured`, `349900`) | None (`NULL` / `NULL`) |
| `1412135` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T11:35:31.448Z` | `payment` (`captured`, `349900`) | None (`NULL` / `NULL`) |
| `1412136` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T11:35:31.656Z` | `payment` (`captured`, `349900`) | None (`NULL` / `NULL`) |
| `1753861` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T12:07:02.735Z` | `payment` (`captured`, `174900`) | None (`NULL` / `NULL`) |
| `1753862` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T12:07:03.136Z` | `payment` (`captured`, `174900`) | None (`NULL` / `NULL`) |
| `2110094` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T13:22:53.334Z` | `payment` (`captured`, `96700`) | None (`NULL` / `NULL`) |
| `2110095` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T13:22:53.463Z` | `payment` (`captured`, `96700`) | None (`NULL` / `NULL`) |
| `2433152` | `payment.captured` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T13:57:24.938Z` | `payment` (`captured`, `234900`) | None (`NULL` / `NULL`) |
| `2433153` | `order.paid` | `received` | `0` | `NULL` | `NULL` | `NULL` | `2026-12-25T13:57:25.160Z` | `payment` (`captured`, `234900`) | None (`NULL` / `NULL`) |

*(For reference, the remaining 2 rows `2745364` and `2745365` from `2026-12-26T05:16:25Z` have `status = 'processed'`, `processed_at` set, and link to `payment_id = 1`, `order_id = 30001` (`confirmed` / `paid`).)*

---

## Recovery Assessment

- **Does any event require recovery?** **No.** All 16 `received` rows are historical 2026-12-25 webhook deliveries whose Razorpay order IDs do not belong to any order in `fazcco-web-db`.
- **Safe Handling:** No action is required; leaving them as `status = 'received'` is harmless because `reconcilePaymentsDaily()` only processes `failed` and expired `processing` rows. If desired for housekeeping later, they can be safely marked `processed` in a one-off maintenance update scoped to `id <= 2433153 AND status = 'received' AND payment_id IS NULL`.
