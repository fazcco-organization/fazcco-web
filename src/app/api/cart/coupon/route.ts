import { NextResponse } from "next/server";
import { setCartCoupon } from "@/features/cart/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { applyCouponSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, applyCouponSchema);
    const { owner } = await resolveCartOwner({ createGuestIfMissing: false });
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
