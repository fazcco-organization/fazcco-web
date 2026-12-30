import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmAdminCodCashCollected } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";

type Context = { params: Promise<{ orderNumber: string }> };

const codCollectedBodySchema = z
  .object({
    note: z.string().trim().max(500).optional(),
  })
  .default({});

export async function POST(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("orders:write");
    const meta = getRequestMeta(req);
    await enforceRateLimit({
      scope: "admin_order_cod_collected",
      identifier: admin.publicId,
      maxRequests: 60,
      windowMs: 15 * 60_000,
    });

    const { orderNumber } = await params;
    const trimmed = orderNumber.trim();
    if (!trimmed || trimmed.length > 32) {
      throw new ValidationError("Invalid order number.");
    }

    const body = await parseJsonBody(req, codCollectedBodySchema);
    const order = await confirmAdminCodCashCollected(trimmed, body, {
      adminId: admin.id,
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
