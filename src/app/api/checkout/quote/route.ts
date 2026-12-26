import { NextResponse } from "next/server";
import { computeCheckoutQuote, getAuthoritativeCart } from "@/features/cart/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { getRequestMeta, handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { checkoutQuoteSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, checkoutQuoteSchema);
    const { owner, userId } = await resolveCartOwner({ createGuestIfMissing: false });
    const meta = getRequestMeta(req);

    await enforceRateLimit({
      scope: "checkout_quote",
      identifier: userId ? `u:${userId}` : `ip:${meta.ip ?? "anon"}`,
      maxRequests: 60,
      windowMs: 5 * 60_000,
    });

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
