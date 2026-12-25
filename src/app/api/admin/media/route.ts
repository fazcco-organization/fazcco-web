import { NextResponse } from "next/server";
import { canAccessPermissions } from "@/features/admin/sections";
import { listMediaAssets, registerMediaAsset } from "@/features/media/service";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { AuthorizationError, ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { mediaListQuerySchema, registerMediaAssetSchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["products:write", "content:write", "categories:write", "products:read"])) {
      throw new AuthorizationError("Missing required permission to view media library.");
    }

    const url = new URL(req.url);
    const parsed = mediaListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      format: url.searchParams.get("format") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listMediaAssets(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["products:write", "content:write"])) {
      throw new AuthorizationError("Missing required permission to register media.");
    }

    await enforceRateLimit({
      scope: "admin_media_register",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 60_000,
    });

    const body = await parseJsonBody(req, registerMediaAssetSchema);
    const meta = getRequestMeta(req);

    const asset = await registerMediaAsset(body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ asset }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
