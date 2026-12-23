import { NextResponse } from "next/server";
import { clearCustomerSessionCookie } from "@/lib/auth/cookies";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { resetPasswordWithToken } from "@/lib/auth/customer-auth";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { resetPasswordSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, resetPasswordSchema);
    await resetPasswordWithToken(body.token, body.password);
    await clearCustomerSessionCookie();
    return NextResponse.json({ message: "Your password has been updated. Please sign in again." });
  } catch (err) {
    return handleApiError(err);
  }
}
