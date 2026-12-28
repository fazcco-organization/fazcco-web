import { NextResponse } from "next/server";
import { processMediaDeletionQueue } from "@/features/media/service";
import { handleApiError } from "@/lib/http";
import { assertCronAuthorized, runCronJobExclusive } from "@/lib/jobs/cron";

async function handleProcessMediaDeletions(req: Request) {
  try {
    assertCronAuthorized(req);
    const summary = await runCronJobExclusive("process-media-deletions", () =>
      processMediaDeletionQueue({ batchSize: 10 }),
    );
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Vercel Cron invokes scheduled endpoints with `GET`. */
export async function GET(req: Request) {
  return handleProcessMediaDeletions(req);
}

/** Preserves manual/Hostinger/external `POST` invocations. */
export async function POST(req: Request) {
  return handleProcessMediaDeletions(req);
}
