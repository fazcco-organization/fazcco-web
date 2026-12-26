import { NextResponse } from "next/server";
import { createCustomerAddress, listCustomerAddresses } from "@/features/customers/service";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { requireCustomer } from "@/lib/auth/customer-auth";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { customerAddressSchema } from "@/lib/validation/schemas";

export async function GET() {
  try {
    const customer = await requireCustomer();
    const addresses = await listCustomerAddresses(customer.id);
    return NextResponse.json({ addresses });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const customer = await requireCustomer();
    const body = await parseJsonBody(req, customerAddressSchema);
    const address = await createCustomerAddress(customer.id, body);
    return NextResponse.json({ address }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
