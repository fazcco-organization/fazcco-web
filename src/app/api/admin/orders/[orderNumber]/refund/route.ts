import { NextResponse } from "next/server";
import { initiateAdminOrderRefund } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { adminOrderRefundSchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ orderNumber: string }> };

export async function POST(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("orders:refund");
    const meta = getRequestMeta(req);
    await enforceRateLimit({
      scope: "admin_order_refund",
      identifier: `${admin.publicId}:${meta.ip ?? "unknown"}`,
      maxRequests: 10,
      windowMs: 60_000,
    });

    const { orderNumber } = await params;
    const trimmed = orderNumber.trim();
    if (!trimmed || trimmed.length > 32) {
      throw new ValidationError("Invalid order number.");
    }

    const body = await parseJsonBody(req, adminOrderRefundSchema);
    const result = await initiateAdminOrderRefund(trimmed, body, {
      adminId: admin.id,
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json(result, {
      status: result.refundStatus === "uncertain" ? 202 : 200,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
