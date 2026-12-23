import { NextResponse } from "next/server";
import { setCartItemQuantity } from "@/features/cart/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { updateCartItemSchema } from "@/lib/validation/schemas";

export async function PATCH(req: Request, context: { params: Promise<{ variantId: string }> }) {
  try {
    assertSameOrigin(req);
    const { variantId } = await context.params;
    const body = await parseJsonBody(req, updateCartItemSchema);
    const { owner } = await resolveCartOwner({ createGuestIfMissing: false });
    if (!owner) {
      return NextResponse.json({
        cart: { cartPublicId: null, items: [], itemCount: 0, subtotalPaise: 0, couponCode: null, hasStockIssue: false },
      });
    }
    const cart = await setCartItemQuantity(owner, { variantPublicId: variantId, quantity: body.quantity });
    return NextResponse.json({ cart });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ variantId: string }> }) {
  try {
    assertSameOrigin(req);
    const { variantId } = await context.params;
    const { owner } = await resolveCartOwner({ createGuestIfMissing: false });
    if (!owner) {
      return NextResponse.json({
        cart: { cartPublicId: null, items: [], itemCount: 0, subtotalPaise: 0, couponCode: null, hasStockIssue: false },
      });
    }
    const cart = await setCartItemQuantity(owner, { variantPublicId: variantId, quantity: 0 });
    return NextResponse.json({ cart });
  } catch (err) {
    return handleApiError(err);
  }
}
