import { NextResponse } from "next/server";
import { setCartCoupon } from "@/features/cart/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { applyCouponSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, applyCouponSchema);
    const { owner, userId } = await resolveCartOwner({ createGuestIfMissing: false });
    const meta = getRequestMeta(req);

    await enforceRateLimit({
      scope: "cart_coupon",
      identifier: userId ? `u:${userId}` : `ip:${meta.ip ?? "anon"}`,
      maxRequests: 30,
      windowMs: 5 * 60_000,
    });

    if (!owner) {
      return NextResponse.json({
        cart: { cartPublicId: null, items: [], itemCount: 0, subtotalPaise: 0, couponCode: null, hasStockIssue: false },
      });
    }
    const cart = await setCartCoupon(owner, body.code);
    return NextResponse.json({ cart });
  } catch (err) {
    return handleApiError(err);
  }
}
