import { NextResponse } from "next/server";
import { releaseExpiredReservations } from "@/features/inventory/service";
import { timingSafeEqualStrings } from "@/lib/auth/tokens";
import { getServerEnv } from "@/lib/env";
import { AuthenticationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";

/**
 * Portable scheduled job endpoint to release expired pending-payment stock reservations.
 * Can be invoked by Vercel Cron, Hostinger cron, or any scheduler with `Authorization: Bearer <CRON_SECRET>`.
 */
export async function POST(req: Request) {
  try {
    const secret = getServerEnv().CRON_SECRET;
    const authHeader = req.headers.get("authorization") ?? "";
    const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!secret || !provided || !timingSafeEqualStrings(provided, secret)) {
      throw new AuthenticationError("Unauthorized job invocation.");
    }

    const result = await releaseExpiredReservations();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
