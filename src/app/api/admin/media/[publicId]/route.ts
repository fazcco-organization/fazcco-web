import { NextResponse } from "next/server";
import { canAccessPermissions } from "@/features/admin/sections";
import {
  getMediaAssetByPublicId,
  requestMediaAssetDeletion,
  updateMediaAssetMetadata,
} from "@/features/media/service";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { AuthorizationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { updateMediaAssetSchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ publicId: string }> };

export async function GET(_req: Request, { params }: Context) {
  try {
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["products:write", "content:write", "categories:write", "products:read"])) {
      throw new AuthorizationError("Missing required permission to view media.");
    }
    const { publicId } = await params;
    const asset = await getMediaAssetByPublicId(publicId);
    return NextResponse.json({ asset });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["products:write", "content:write"])) {
      throw new AuthorizationError("Missing required permission to update media.");
    }

    const { publicId } = await params;
    const body = await parseJsonBody(req, updateMediaAssetSchema);
    const meta = getRequestMeta(req);

    const asset = await updateMediaAssetMetadata(publicId, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ asset });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["products:write", "content:write"])) {
      throw new AuthorizationError("Missing required permission to delete media.");
    }

    const { publicId } = await params;
    const meta = getRequestMeta(req);

    const result = await requestMediaAssetDeletion(publicId, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
