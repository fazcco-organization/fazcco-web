import { NextResponse } from "next/server";
import { cmsPageInputSchema } from "@/features/cms/pages";
import { createAdminCmsPage, listAdminCmsPages } from "@/features/cms/service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

export async function GET() {
  try {
    await requireAdminPermission("content:write");
    const pages = await listAdminCmsPages();
    return NextResponse.json({ pages });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");

    await enforceRateLimit({
      scope: "admin_cms_page_write",
      identifier: admin.publicId,
      maxRequests: 40,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, cmsPageInputSchema);
    const meta = getRequestMeta(req);
    const page = await createAdminCmsPage(body, admin, { ip: meta.ip });
    return NextResponse.json({ page }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
