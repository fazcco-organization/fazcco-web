# FAZCCO — Payment Safety Deployment Readiness Report

**Date:** 2026-12-28  
**Scope:** Strict read-only deployment readiness audit across Payment Safety Stages 1–3  
**Production State:** No migrations applied, no Vercel/env changes made, live payments not enabled.  

---

## 1. Database — **PASS**

- **Migration Ordering ([drizzle/meta/_journal.json](file:///d:/FEDONIX/fazcco/drizzle/meta/_journal.json)):**
  - `0000_wandering_bushwacker` (baseline) → `0001_lumpy_vance_astro` (`payment_review`, `payments.captured_at`, `payment_events` state/retry columns + backfill, `payment_refunds`) → `0002_chilly_sunset_bain` (`payment_refunds.locked_at`).
- **Existing Production Compatibility:**
  - All changes in `0001` and `0002` are additive and non-destructive.
  - Existing `payment_events` rows with `processed_at IS NOT NULL` are backfilled to `status = 'processed'` ([drizzle/0001_lumpy_vance_astro.sql:40](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql#L40)).
  - `payment_refunds.locked_at` is nullable (`NULL` default), preserving any existing rows.
  - **Migration Status:** Confirmed via audit history that neither `0001` nor `0002` has been applied to production (`scripts/db-migrate.ts` was not executed).
- **Backup & Migration Commands:**
  1. Take a TiDB Cloud snapshot / logical backup (`mysqldump` or TiDB Cloud Console Backup) before migrating.
  2. Run forward-only migrations ([scripts/db-migrate.ts](file:///d:/FEDONIX/fazcco/scripts/db-migrate.ts), [drizzle.config.ts](file:///d:/FEDONIX/fazcco/drizzle.config.ts)):
     ```bash
     pnpm db:migrate
     ```
- **Post-Migration Verification Queries (Read-Only):**
  ```sql
  SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY id;
  SHOW COLUMNS FROM orders LIKE 'status';
  SHOW COLUMNS FROM payments LIKE 'captured_at';
  SHOW COLUMNS FROM payment_events LIKE 'status';
  SHOW TABLES LIKE 'payment_refunds';
  SHOW COLUMNS FROM payment_refunds LIKE 'locked_at';
  SELECT status, COUNT(*) FROM payment_events GROUP BY status;
  ```

---

## 2. Vercel — **PASS (with Hosting-Tier Compliance Note)**

- **Required Environment Variable Names ([src/lib/env.ts](file:///d:/FEDONIX/fazcco/src/lib/env.ts), [.env.example](file:///d:/FEDONIX/fazcco/.env.example)):**
  - Database: `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`, `DB_SSL`, `DB_POOL_SIZE`, `DB_QUEUE_LIMIT`, `DB_CONNECT_TIMEOUT_MS`
  - Auth & Jobs: `SESSION_COOKIE_NAME`, `ADMIN_SESSION_COOKIE_NAME`, `GUEST_CART_COOKIE_NAME`, `ORDER_RESERVATION_TTL_MINUTES`, `CRON_SECRET`
  - Razorpay: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`
  - Other: `NEXT_PUBLIC_SITE_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`
- **Cron Registration ([vercel.json](file:///d:/FEDONIX/fazcco/vercel.json)):**
  - `0 2 * * *` → `/api/jobs/release-reservations`
  - `30 2 * * *` → `/api/jobs/process-media-deletions`
  - `45 2 * * *` → `/api/jobs/reconcile-payments`
  - All three export `GET` and `POST`, protected by `assertCronAuthorized()` (`Authorization: Bearer <CRON_SECRET>`).
- **Production Build & Route Availability:** `pnpm build` verified (exit code `0`, 54/54 static pages, all `/api/admin/orders/[orderNumber]/{recover,refund,reconcile}` and `/api/jobs/reconcile-payments` routes compiled).
- **Hosting-Tier Note:** As noted in [FREE_TIER_CAPACITY_AND_OPTIMIZATION_AUDIT.md](file:///d:/FEDONIX/fazcco/FREE_TIER_CAPACITY_AND_OPTIMIZATION_AUDIT.md), Vercel Hobby prohibits commercial e-commerce; upgrade to Vercel Pro or host on Hostinger Node (`next start`) for live commercial launch.

---

## 3. Razorpay — **PASS**

- **Required Dashboard Webhook Events:**
  - `payment.authorized`
  - `payment.captured`
  - `order.paid`
  - `payment.failed`
  - `refund.processed`
  - `refund.failed`
- **Webhook Security ([src/app/api/payments/razorpay/webhook/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/payments/razorpay/webhook/route.ts), [src/lib/razorpay.ts](file:///d:/FEDONIX/fazcco/src/lib/razorpay.ts)):**
  - Raw request body HMAC-SHA256 verification via `verifyRazorpayWebhookSignature()` using `RAZORPAY_WEBHOOK_SECRET` and `timingSafeEqualStrings()`.
- **Test-Mode Verification Procedure (No Live Money):**
  1. Configure `RAZORPAY_KEY_ID` / `NEXT_PUBLIC_RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in staging/preview using Razorpay **Test Mode** credentials only.
  2. Test normal capture, expired-reservation capture (`payment_review`), admin `recover`, admin `refund` (`X-Refund-Idempotency`), and `/api/jobs/reconcile-payments` in Test Mode before ever switching to live keys.

---

## 4. Application — **PASS**

- **RBAC ([src/lib/auth/permissions.ts](file:///d:/FEDONIX/fazcco/src/lib/auth/permissions.ts)):** `orders:refund` granted to `super_admin` and `store_manager`; excluded from `order_fulfillment`.
- **Customer API Isolation:** `audit_logs` (`payment.mismatch_detected`), `payment_refunds`, and `payment_events` are accessible only via admin routes/pages, never in `/api/orders/*`, `/api/account/*`, or `hydrateOrderDetail()`.
- **Guest Checkout & Failure Handling:** Guest orders (`userId: null`, SHA-256 `trackingTokenHash`), `payment_review` escalation, `FOR UPDATE` mutual exclusion, and `503` DB unavailability mapping all verified (`60` test files, `284` unit tests passing).

---

## 5. Operational Safety — **PASS**

- **Safe Procedure to Keep Live Payments Disabled:**
  - Leave `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, and `RAZORPAY_WEBHOOK_SECRET` unset in production (so `isRazorpayConfigured()` returns `false` and online checkout is disabled), **or** deploy initially with Razorpay Test Mode keys only in a password-protected/preview environment.
- **Controlled Deployment Sequence:**
  1. Set `CRON_SECRET` and verify all env vars in hosting dashboard (keep Razorpay keys unset or Test Mode until ready).
  2. Take a full TiDB Cloud backup.
  3. Apply migrations (`pnpm db:migrate`) and run the Section 1 verification queries.
  4. Deploy application build (`vercel.json` + Stages 1–3 code).
  5. Run post-deployment smoke tests:
     - `GET /api/jobs/reconcile-payments` without auth → expect `401`.
     - `GET /api/jobs/reconcile-payments` with `Authorization: Bearer <CRON_SECRET>` → expect `200 { ok: true, status: "completed", ... }`.
     - Verify `/admin/orders` loads cleanly and `order_fulfillment` receives `403` on `/api/admin/orders/<id>/refund`.
  6. Configure Razorpay webhook URL (`https://<domain>/api/payments/razorpay/webhook`) and enable the 6 required events.
- **Rollback Limitations:**
  - `scripts/db-migrate.ts` is forward-only (no automated down-migrations).
  - Because `0001` and `0002` are additive, existing rows remain intact; however, rolling back application code to pre-Stage 1 while `orders` contains `status = 'payment_review'` rows would cause old code to encounter an unknown enum value. Therefore, resolve/reconcile any `payment_review` orders (or restore the pre-migration DB snapshot) before rolling back application code.
- **Monitoring & Failure Response:**
  - Monitor Vercel Function logs for `[reconcile-payments]` failures, TiDB Cloud Console for RU/connection usage, and `/admin/orders?status=payment_review` for late-captured orders.

---

## 6. Free-Tier Constraints — **PASS**

- Zero new paid dependencies or external schedulers added (`package.json` unchanged).
- Compatible with TiDB Cloud Starter (bounded `connectionLimit: 3`, `queueLimit: 10`, `limitPerCategory <= 20`, `timeBudgetMs: 20_000`) and Vercel Hobby cron schedule (`0 2 * * *`, `30 2 * * *`, `45 2 * * *`).

---

## Conclusion

**READY FOR CONTROLLED DEPLOYMENT** *(in Test Mode / with live payments disabled until `pnpm db:migrate` is executed, post-migration verification passes, and Vercel hosting-tier compliance is confirmed for commercial launch).*
