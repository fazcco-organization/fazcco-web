import { NextResponse } from "next/server";
import { computeCheckoutQuote, getAuthoritativeCart } from "@/features/cart/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { checkoutQuoteSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, checkoutQuoteSchema);
    const { owner, userId } = await resolveCartOwner({ createGuestIfMissing: false });

    let items = body.items;
    let couponCode = body.couponCode;

    if (!items || items.length === 0) {
      if (owner) {
        const cart = await getAuthoritativeCart(owner);
        items = cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
        couponCode = couponCode ?? cart.couponCode ?? undefined;
      } else {
        items = [];
      }
    }

    const quote = await computeCheckoutQuote({
      items,
      stateCode: body.stateCode,
      couponCode,
      userId,
    });

    return NextResponse.json({ quote });
  } catch (err) {
    return handleApiError(err);
  }
}
