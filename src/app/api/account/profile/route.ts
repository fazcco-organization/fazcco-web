import { NextResponse } from "next/server";
import { updateCustomerProfile } from "@/features/customers/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { requireCustomer } from "@/lib/auth/customer-auth";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { updateProfileSchema } from "@/lib/validation/schemas";

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const customer = await requireCustomer();
    const body = await parseJsonBody(req, updateProfileSchema);
    const updated = await updateCustomerProfile(customer.id, body);

    return NextResponse.json({
      customer: {
        publicId: updated.publicId,
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        emailVerified: Boolean(updated.emailVerifiedAt),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
