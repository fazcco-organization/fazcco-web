import { NextResponse } from "next/server";
import { processMediaDeletionQueue } from "@/features/media/service";
import { timingSafeEqualStrings } from "@/lib/auth/tokens";
import { getServerEnv } from "@/lib/env";
import { AuthenticationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";

/**
 * Portable scheduled job endpoint to process pending Cloudinary asset deletions.
 * Guarded by `Authorization: Bearer <CRON_SECRET>`.
 */
export async function POST(req: Request) {
  try {
    const secret = getServerEnv().CRON_SECRET;
    const authHeader = req.headers.get("authorization") ?? "";
    const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!secret || !provided || !timingSafeEqualStrings(provided, secret)) {
      throw new AuthenticationError("Unauthorized job invocation.");
    }

    const summary = await processMediaDeletionQueue({ batchSize: 10 });
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    return handleApiError(err);
  }
}
