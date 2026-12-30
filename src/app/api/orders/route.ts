import { NextResponse } from "next/server";
import { getAuthoritativeCart } from "@/features/cart/service";
import { createPendingOrder, listCustomerOrders } from "@/features/orders/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { requireCustomer } from "@/lib/auth/customer-auth";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { createOrderSchema } from "@/lib/validation/schemas";

/** Authenticated customer's own order history. */
export async function GET() {
  try {
    const customer = await requireCustomer();
    const orders = await listCustomerOrders(customer.id);
    return NextResponse.json({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Creates a pending order (guest or authenticated).
 * Server recalculates all commercial values and reserves stock atomically.
 * Payment status remains `pending` until Phase 4 Razorpay verification/webhooks.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, createOrderSchema);
    const { owner, userId } = await resolveCartOwner({ createGuestIfMissing: false });
    const meta = getRequestMeta(req);

    await enforceRateLimit({
      scope: "order_create",
      identifier: userId ? `u:${userId}` : `ip:${meta.ip ?? "anon"}`,
      maxRequests: 15,
      windowMs: 10 * 60_000,
    });

    let items = body.items;
    let couponCode = body.couponCode;
    const isBuyNow = body.checkoutMode === "buy_now";

    if (!isBuyNow && (!items || items.length === 0)) {
      if (owner) {
        const cart = await getAuthoritativeCart(owner);
        items = cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
        couponCode = couponCode ?? cart.couponCode ?? undefined;
      } else {
        items = [];
      }
    }

    const idempotencyKey = req.headers.get("idempotency-key")?.trim() || body.idempotencyKey;

    const result = await createPendingOrder({
      items: items ?? [],
      shippingAddress: body.shippingAddress,
      paymentMethod: body.paymentMethod,
      couponCode,
      customerNotes: body.customerNotes,
      idempotencyKey,
      userId,
      cartOwner: isBuyNow ? undefined : (owner ?? undefined),
    });

    return NextResponse.json(
      {
        order: result.order,
        trackingToken: result.trackingToken,
        idempotentReplay: result.idempotentReplay,
      },
      { status: result.idempotentReplay ? 200 : 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
