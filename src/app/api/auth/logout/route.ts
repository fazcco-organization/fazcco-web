import { NextResponse } from "next/server";
import { clearCustomerSessionCookie, getCustomerSessionCookie } from "@/lib/auth/cookies";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { revokeCustomerSession } from "@/lib/auth/customer-auth";
import { isDatabaseConfigured } from "@/lib/db";
import { handleApiError } from "@/lib/http";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const token = await getCustomerSessionCookie();
    if (token && isDatabaseConfigured()) {
      await revokeCustomerSession(token);
    }
    await clearCustomerSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
