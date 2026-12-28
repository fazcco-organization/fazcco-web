import { NextResponse } from "next/server";
import { releaseExpiredReservations } from "@/features/inventory/service";
import { handleApiError } from "@/lib/http";
import { assertCronAuthorized, runCronJobExclusive } from "@/lib/jobs/cron";

async function handleReleaseReservations(req: Request) {
  try {
    assertCronAuthorized(req);
    const result = await runCronJobExclusive("release-reservations", () => releaseExpiredReservations());
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Vercel Cron invokes scheduled endpoints with `GET`. */
export async function GET(req: Request) {
  return handleReleaseReservations(req);
}

/** Preserves manual/Hostinger/external `POST` invocations. */
export async function POST(req: Request) {
  return handleReleaseReservations(req);
}
