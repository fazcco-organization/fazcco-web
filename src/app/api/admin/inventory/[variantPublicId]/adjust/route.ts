import { NextResponse } from "next/server";
import { adjustInventoryStock } from "@/features/inventory/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { adjustInventorySchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ variantPublicId: string }> };

export async function POST(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("inventory:write");
    const { variantPublicId } = await params;
    const body = await parseJsonBody(req, adjustInventorySchema);
    const meta = getRequestMeta(req);

    const result = await adjustInventoryStock(variantPublicId, body, {
      adminId: admin.id,
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ inventory: result });
  } catch (err) {
    return handleApiError(err);
  }
}
