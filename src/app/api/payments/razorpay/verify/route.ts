import { NextResponse } from "next/server";
import { verifyRazorpayPaymentForOrder } from "@/features/payments/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { verifyRazorpayPaymentSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, verifyRazorpayPaymentSchema);
    const customer = await getCurrentCustomer();
    const meta = getRequestMeta(req);

    await enforceRateLimit({
      scope: "razorpay_payment_verify",
      identifier: customer ? `u:${customer.id}` : `ip:${meta.ip ?? "anon"}`,
      maxRequests: 30,
      windowMs: 10 * 60_000,
    });

    const result = await verifyRazorpayPaymentForOrder({
      orderNumber: body.orderNumber,
      trackingToken: body.trackingToken,
      userId: customer?.id ?? null,
      razorpayOrderId: body.razorpayOrderId,
      razorpayPaymentId: body.razorpayPaymentId,
      razorpaySignature: body.razorpaySignature,
    });

    return NextResponse.json({ verification: result });
  } catch (err) {
    return handleApiError(err);
  }
}
