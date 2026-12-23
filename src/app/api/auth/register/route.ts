import { NextResponse } from "next/server";
import { mergeGuestCartIntoCustomerCart } from "@/features/cart/service";
import { clearGuestCartCookie, getGuestCartCookie, setCustomerSessionCookie } from "@/lib/auth/cookies";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { registerCustomer } from "@/lib/auth/customer-auth";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { registerSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, registerSchema);
    const meta = getRequestMeta(req);
    const { customer, session } = await registerCustomer(body, meta);

    await setCustomerSessionCookie(session.rawToken, session.expiresAt);

    const guestCartToken = await getGuestCartCookie();
    if (guestCartToken) {
      await mergeGuestCartIntoCustomerCart(guestCartToken, customer.id);
      await clearGuestCartCookie();
    }

    return NextResponse.json(
      { customer: { publicId: customer.publicId, name: customer.name, email: customer.email, phone: customer.phone } },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
