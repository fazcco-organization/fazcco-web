import { NextResponse } from "next/server";
import { reconcileAdminOrder } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError } from "@/lib/http";

type Context = { params: Promise<{ orderNumber: string }> };

export async function POST(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("orders:write");
    const meta = getRequestMeta(req);
    await enforceRateLimit({
      scope: "admin_order_reconcile",
      identifier: `${admin.publicId}:${meta.ip ?? "unknown"}`,
      maxRequests: 20,
      windowMs: 60_000,
    });

    const { orderNumber } = await params;
    const trimmed = orderNumber.trim();
    if (!trimmed || trimmed.length > 32) {
      throw new ValidationError("Invalid order number.");
    }

    const order = await reconcileAdminOrder(trimmed, {
      adminId: admin.id,
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
