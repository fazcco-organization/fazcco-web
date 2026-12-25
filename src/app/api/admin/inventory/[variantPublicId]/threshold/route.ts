import { NextResponse } from "next/server";
import { updateInventoryThreshold } from "@/features/inventory/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { updateInventoryThresholdSchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ variantPublicId: string }> };

export async function PATCH(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("inventory:write");
    const { variantPublicId } = await params;
    const body = await parseJsonBody(req, updateInventoryThresholdSchema);
    const meta = getRequestMeta(req);

    const result = await updateInventoryThreshold(variantPublicId, body.lowStockThreshold, {
      adminId: admin.id,
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ inventory: result });
  } catch (err) {
    return handleApiError(err);
  }
}
