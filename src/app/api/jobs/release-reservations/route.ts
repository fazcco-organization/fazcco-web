import { NextResponse } from "next/server";
import { releaseExpiredReservations } from "@/features/inventory/service";
import { cleanupExpiredRateLimits } from "@/lib/auth/rate-limit";
import { handleApiError } from "@/lib/http";
import { assertCronAuthorized, runCronJobExclusive } from "@/lib/jobs/cron";

async function handleReleaseReservations(req: Request) {
  try {
    assertCronAuthorized(req);
    const result = await runCronJobExclusive("release-reservations", async () => {
      const reservationResult = await releaseExpiredReservations();
      let rateLimitsDeleted = 0;
      try {
        const cleanupResult = await cleanupExpiredRateLimits();
        rateLimitsDeleted = cleanupResult.deletedCount;
      } catch (err) {
        console.warn("[cron:release-reservations] Expired rate-limit cleanup failed", {
          errorName: err instanceof Error ? err.name : "UnknownError",
        });
      }
      return {
        ...reservationResult,
        rateLimitsDeleted,
      };
    });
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
