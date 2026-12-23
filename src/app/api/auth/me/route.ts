import { NextResponse } from "next/server";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";
import { handleApiError } from "@/lib/http";

export async function GET() {
  try {
    const customer = await getCurrentCustomer();
    if (!customer) {
      return NextResponse.json({ customer: null }, { status: 200 });
    }
    return NextResponse.json({
      customer: {
        publicId: customer.publicId,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        emailVerified: Boolean(customer.emailVerifiedAt),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
