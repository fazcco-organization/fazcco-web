import { NextResponse } from "next/server";
import { canAccessPermissions } from "@/features/admin/sections";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { createSignedUploadParams } from "@/lib/cloudinary";
import { AuthorizationError } from "@/lib/errors";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { mediaSignRequestSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["products:write", "content:write"])) {
      throw new AuthorizationError("Missing required permission to upload media.");
    }

    await enforceRateLimit({
      scope: "admin_media_sign",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 60_000,
    });

    await parseJsonBody(req, mediaSignRequestSchema);
    const params = createSignedUploadParams();

    return NextResponse.json({ upload: params });
  } catch (err) {
    return handleApiError(err);
  }
}
