import { NextResponse } from "next/server";
import { reconcilePaymentsDaily } from "@/features/payments/service";
import { handleApiError } from "@/lib/http";
import { assertCronAuthorized, runCronJobExclusive } from "@/lib/jobs/cron";

async function handleReconcilePayments(req: Request) {
  try {
    assertCronAuthorized(req);
    const summary = await runCronJobExclusive("reconcile-payments", () => reconcilePaymentsDaily());
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Vercel Cron invokes scheduled endpoints with `GET`. */
export async function GET(req: Request) {
  return handleReconcilePayments(req);
}

/** Preserves manual/Hostinger/external `POST` invocations. */
export async function POST(req: Request) {
  return handleReconcilePayments(req);
}
