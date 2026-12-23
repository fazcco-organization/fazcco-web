import { NextResponse } from "next/server";
import { trackGuestOrder } from "@/features/orders/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { trackOrderSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, trackOrderSchema);
    const meta = getRequestMeta(req);
    const order = await trackGuestOrder({
      orderNumber: body.orderNumber,
      email: body.email,
      trackingToken: body.trackingToken,
      ip: meta.ip,
    });
    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
