import "server-only";
import { timingSafeEqualStrings } from "@/lib/auth/tokens";
import { getServerEnv } from "@/lib/env";
import { AuthenticationError } from "@/lib/errors";

const activeCronJobs = new Set<string>();

/**
 * Verifies `Authorization: Bearer <CRON_SECRET>` using constant-time comparison.
 * Works for both Vercel Cron (`GET`) and manual/external (`POST`) triggers.
 */
export function assertCronAuthorized(req: Request): void {
  const secret = getServerEnv().CRON_SECRET;
  const authHeader = req.headers.get("authorization") ?? "";
  const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!secret || !provided || !timingSafeEqualStrings(provided, secret)) {
    throw new AuthenticationError("Unauthorized job invocation.");
  }
}

/**
 * Prevents overlapping execution of the same cron job within a warm runtime instance.
 * Cross-instance idempotency is enforced at the database layer.
 */
export async function runCronJobExclusive<T extends Record<string, unknown>>(
  jobName: string,
  fn: () => Promise<T>,
): Promise<(T & { skipped?: false }) | { skipped: true; reason: "already_running" }> {
  if (activeCronJobs.has(jobName)) {
    return { skipped: true, reason: "already_running" };
  }

  activeCronJobs.add(jobName);
  try {
    return await fn();
  } finally {
    activeCronJobs.delete(jobName);
  }
}
