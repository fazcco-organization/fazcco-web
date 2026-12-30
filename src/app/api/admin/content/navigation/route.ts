import { NextResponse } from "next/server";
import { siteNavigationConfigSchema } from "@/features/cms/site-config";
import { readSiteNavigationUncached, updateSiteNavigation } from "@/features/cms/site-config-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

export async function GET() {
  try {
    await requireAdminPermission("content:write");
    const navigation = await readSiteNavigationUncached();
    return NextResponse.json({ navigation });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");

    await enforceRateLimit({
      scope: "admin_cms_nav_write",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, siteNavigationConfigSchema);
    const meta = getRequestMeta(req);
    const navigation = await updateSiteNavigation(body, admin, { ip: meta.ip });
    return NextResponse.json({ navigation });
  } catch (err) {
    return handleApiError(err);
  }
}
