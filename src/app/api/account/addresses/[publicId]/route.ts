import { NextResponse } from "next/server";
import { deleteCustomerAddress, updateCustomerAddress } from "@/features/customers/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { requireCustomer } from "@/lib/auth/customer-auth";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { customerAddressSchema } from "@/lib/validation/schemas";

export async function PATCH(req: Request, context: { params: Promise<{ publicId: string }> }) {
  try {
    assertSameOrigin(req);
    const customer = await requireCustomer();
    const { publicId } = await context.params;
    const body = await parseJsonBody(req, customerAddressSchema);
    const address = await updateCustomerAddress(customer.id, publicId, body);
    return NextResponse.json({ address });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ publicId: string }> }) {
  try {
    assertSameOrigin(req);
    const customer = await requireCustomer();
    const { publicId } = await context.params;
    await deleteCustomerAddress(customer.id, publicId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
