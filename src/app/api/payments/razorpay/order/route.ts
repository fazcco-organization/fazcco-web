import { NextResponse } from "next/server";
import { createRazorpayOrderForAppOrder } from "@/features/payments/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { createRazorpayOrderSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, createRazorpayOrderSchema);
    const customer = await getCurrentCustomer();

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
