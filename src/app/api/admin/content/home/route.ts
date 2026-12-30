import { NextResponse } from "next/server";
import { homeSectionsConfigSchema } from "@/features/cms/site-config";
import { readHomeSectionsUncached, updateHomeSections } from "@/features/cms/site-config-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

export async function GET() {
  try {
    await requireAdminPermission("content:write");
    const homeSections = await readHomeSectionsUncached();
    return NextResponse.json({ homeSections });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");

    await enforceRateLimit({
      scope: "admin_cms_home_write",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, homeSectionsConfigSchema);
    const meta = getRequestMeta(req);
    const homeSections = await updateHomeSections(body, admin, { ip: meta.ip });
    return NextResponse.json({ homeSections });
  } catch (err) {
    return handleApiError(err);
  }
}
