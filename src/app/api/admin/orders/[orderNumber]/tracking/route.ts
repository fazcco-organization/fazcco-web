import { NextResponse } from "next/server";
import { updateAdminOrderTracking } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { updateAdminOrderTrackingSchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ orderNumber: string }> };

export async function PATCH(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("orders:write");
    const { orderNumber } = await params;
    const trimmed = orderNumber.trim();
    if (!trimmed || trimmed.length > 32) {
      throw new ValidationError("Invalid order number.");
    }

    const body = await parseJsonBody(req, updateAdminOrderTrackingSchema);
    const meta = getRequestMeta(req);

    const order = await updateAdminOrderTracking(trimmed, body, {
      adminId: admin.id,
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
