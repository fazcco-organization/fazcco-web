import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { requestPasswordReset } from "@/lib/auth/customer-auth";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { forgotPasswordSchema } from "@/lib/validation/schemas";

/**
 * Always returns the same generic message regardless of whether the email exists.
 * Phase 4 will enqueue the Brevo email outbox notification using the generated token.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, forgotPasswordSchema);
    const meta = getRequestMeta(req);
    await requestPasswordReset(body.email, meta);

    return NextResponse.json({
      message: "If an account exists for that email, a password reset link will be sent shortly.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
