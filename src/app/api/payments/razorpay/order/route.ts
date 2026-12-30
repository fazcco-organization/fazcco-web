import { NextResponse } from "next/server";
import { createRazorpayOrderForAppOrder } from "@/features/payments/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { createRazorpayOrderSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, createRazorpayOrderSchema);
    const customer = await getCurrentCustomer();
    const meta = getRequestMeta(req);

    await enforceRateLimit({
      scope: "razorpay_order_create",
      identifier: customer ? `u:${customer.id}` : `ip:${meta.ip ?? "anon"}`,
      maxRequests: 20,
      windowMs: 10 * 60_000,
    });

    const paymentOrder = await createRazorpayOrderForAppOrder({
      orderNumber: body.orderNumber,
      trackingToken: body.trackingToken,
      userId: customer?.id ?? null,
    });

    return NextResponse.json({ paymentOrder });
  } catch (err) {
    return handleApiError(err);
  }
}
