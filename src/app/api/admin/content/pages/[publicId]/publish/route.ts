import { NextResponse } from "next/server";
import { z } from "zod";
import { publishCmsPageSchema } from "@/features/cms/pages";
import { setAdminCmsPagePublished } from "@/features/cms/service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

type RouteContext = { params: Promise<{ publicId: string }> };

const publicIdSchema = z.string().trim().min(10).max(32);

export async function PATCH(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");
    const { publicId: rawId } = await params;
    const parsedId = publicIdSchema.safeParse(rawId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid page identifier.");
    }

    await enforceRateLimit({
      scope: "admin_cms_page_publish",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, publishCmsPageSchema);
    const meta = getRequestMeta(req);
    const page = await setAdminCmsPagePublished(
      parsedId.data,
      body.isPublished,
      admin,
      { ip: meta.ip },
    );

    return NextResponse.json({ page });
  } catch (err) {
    return handleApiError(err);
  }
}
