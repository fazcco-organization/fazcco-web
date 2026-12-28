import { NextResponse } from "next/server";
import { processPendingOrderNotifications } from "@/features/notifications/order-emails";
import { handleApiError } from "@/lib/http";
import { assertCronAuthorized, runCronJobExclusive } from "@/lib/jobs/cron";

async function handleProcessNotifications(req: Request) {
  try {
    assertCronAuthorized(req);
    const summary = await runCronJobExclusive("process-notifications", () => processPendingOrderNotifications());
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Vercel Cron invokes scheduled endpoints with `GET`. */
export async function GET(req: Request) {
  return handleProcessNotifications(req);
}

/** Preserves manual/Hostinger/external `POST` invocations. */
export async function POST(req: Request) {
  return handleProcessNotifications(req);
}
