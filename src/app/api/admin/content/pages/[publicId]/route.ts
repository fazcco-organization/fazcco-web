import { NextResponse } from "next/server";
import { z } from "zod";
import { cmsPageInputSchema } from "@/features/cms/pages";
import {
  deleteAdminCmsPage,
  getAdminCmsPageByPublicId,
  updateAdminCmsPage,
} from "@/features/cms/service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

type RouteContext = { params: Promise<{ publicId: string }> };

const publicIdSchema = z.string().trim().min(10).max(32);

function parsePublicId(raw: string): string {
  const parsed = publicIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError("Invalid page identifier.");
  }
  return parsed.data;
}

export async function GET(_req: Request, { params }: RouteContext) {
  try {
    await requireAdminPermission("content:write");
    const { publicId: rawId } = await params;
    const page = await getAdminCmsPageByPublicId(parsePublicId(rawId));
    return NextResponse.json({ page });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");
    const { publicId: rawId } = await params;
    const publicId = parsePublicId(rawId);

    await enforceRateLimit({
      scope: "admin_cms_page_write",
      identifier: admin.publicId,
      maxRequests: 40,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, cmsPageInputSchema);
    const meta = getRequestMeta(req);
    const page = await updateAdminCmsPage(publicId, body, admin, { ip: meta.ip });
    return NextResponse.json({ page });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("content:write");
    const { publicId: rawId } = await params;
    const publicId = parsePublicId(rawId);

    await enforceRateLimit({
      scope: "admin_cms_page_write",
      identifier: admin.publicId,
      maxRequests: 20,
      windowMs: 15 * 60_000,
    });

    const meta = getRequestMeta(req);
    const result = await deleteAdminCmsPage(publicId, admin, { ip: meta.ip });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
