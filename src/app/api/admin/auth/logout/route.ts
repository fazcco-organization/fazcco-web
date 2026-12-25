import { NextResponse } from "next/server";
import { recordAdminAuditLog } from "@/features/admin/audit";
import { getAdminFromSessionToken, revokeAdminSession } from "@/lib/auth/admin-auth";
import { clearAdminSessionCookie, getAdminSessionCookie } from "@/lib/auth/cookies";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { isDatabaseConfigured } from "@/lib/db";
import { AuthenticationError } from "@/lib/errors";
import { getRequestMeta, handleApiError } from "@/lib/http";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const meta = getRequestMeta(req);
    const token = await getAdminSessionCookie();
    const admin = token && isDatabaseConfigured() ? await getAdminFromSessionToken(token) : null;

    if (token && isDatabaseConfigured()) {
      await revokeAdminSession(token);
    }
    await clearAdminSessionCookie();

    if (!admin) {
      throw new AuthenticationError("Admin authentication required.");
    }

    await recordAdminAuditLog({
      adminPublicId: admin.publicId,
      action: "admin.logout",
      entityType: "admin_session",
      entityId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
