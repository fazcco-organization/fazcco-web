import { NextResponse } from "next/server";
import { getAdminStoreProfile, updateStoreProfile } from "@/features/settings/service";
import { storeProfileInputSchema } from "@/features/settings/store-profile";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

export async function GET() {
  try {
    await requireAdminPermission("settings:write");
    const result = await getAdminStoreProfile();
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("settings:write");

    await enforceRateLimit({
      scope: "admin_store_profile",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, storeProfileInputSchema);
    const meta = getRequestMeta(req);

    const result = await updateStoreProfile(body, admin, {
      ip: meta.ip,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
