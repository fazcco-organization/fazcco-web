import { NextResponse } from "next/server";
import { getAuthoritativeCart } from "@/features/cart/service";
import { handleApiError, resolveCartOwner } from "@/lib/http";

export async function GET() {
  try {
    const { owner } = await resolveCartOwner({ createGuestIfMissing: false });
    if (!owner) {
      return NextResponse.json({
        cart: { cartPublicId: null, items: [], itemCount: 0, subtotalPaise: 0, couponCode: null, hasStockIssue: false },
      });
    }
    const cart = await getAuthoritativeCart(owner);
    return NextResponse.json({ cart });
  } catch (err) {
    return handleApiError(err);
  }
}
