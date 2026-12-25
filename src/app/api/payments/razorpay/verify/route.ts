import { NextResponse } from "next/server";
import { verifyRazorpayPaymentForOrder } from "@/features/payments/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { verifyRazorpayPaymentSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, verifyRazorpayPaymentSchema);
    const customer = await getCurrentCustomer();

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
