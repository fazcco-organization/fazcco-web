import { NextResponse } from "next/server";
import { recordAdminAuditLog } from "@/features/admin/audit";
import { toSafeAdminDto } from "@/features/admin/types";
import { loginAdmin } from "@/lib/auth/admin-auth";
import { setAdminSessionCookie } from "@/lib/auth/cookies";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { loginSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, loginSchema);
    const meta = getRequestMeta(req);
    const { admin, session } = await loginAdmin(body, meta);

    await setAdminSessionCookie(session.rawToken, session.expiresAt);
    await recordAdminAuditLog({
      adminPublicId: admin.publicId,
      action: "admin.login",
      entityType: "admin_user",
      entityId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ admin: toSafeAdminDto(admin) });
  } catch (err) {
    return handleApiError(err);
  }
}
