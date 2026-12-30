import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminShippingSlips } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { handleApiError, parseJsonBody } from "@/lib/http";

const shippingSlipsRequestSchema = z.object({
  orderNumbers: z
    .array(z.string().trim().min(1).max(32))
    .min(1, "Select at least one order.")
    .max(100, "You can print up to 100 shipping slips at a time."),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("orders:read");
    await enforceRateLimit({
      scope: "admin_shipping_slips",
      identifier: admin.publicId,
      maxRequests: 20,
      windowMs: 15 * 60_000,
    });
    const body = await parseJsonBody(req, shippingSlipsRequestSchema);
    const slips = await getAdminShippingSlips(body.orderNumbers);
    return NextResponse.json({ slips });
  } catch (err) {
    return handleApiError(err);
  }
}
