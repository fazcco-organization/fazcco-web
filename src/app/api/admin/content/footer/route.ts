import { NextResponse } from "next/server";
import { siteFooterConfigSchema } from "@/features/cms/site-config";
import { readSiteFooterUncached, updateSiteFooter } from "@/features/cms/site-config-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

export async function GET() {
  try {
    await requireAdminPermission("content:write");
    const footer = await readSiteFooterUncached();
    return NextResponse.json({ footer });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");

    await enforceRateLimit({
      scope: "admin_cms_footer_write",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, siteFooterConfigSchema);
    const meta = getRequestMeta(req);
    const footer = await updateSiteFooter(body, admin, { ip: meta.ip });
    return NextResponse.json({ footer });
  } catch (err) {
    return handleApiError(err);
  }
}
