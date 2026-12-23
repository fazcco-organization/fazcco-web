import { NextResponse } from "next/server";
import { addCartItem } from "@/features/cart/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { handleApiError, parseJsonBody, resolveCartOwner } from "@/lib/http";
import { addCartItemSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, addCartItemSchema);
    const { owner } = await resolveCartOwner({ createGuestIfMissing: true });
    const cart = await addCartItem(owner!, { variantPublicId: body.variantId, quantity: body.quantity });
    return NextResponse.json({ cart }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
