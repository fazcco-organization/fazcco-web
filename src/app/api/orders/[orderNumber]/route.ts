import { NextResponse } from "next/server";
import { getCustomerOrderByNumber } from "@/features/orders/service";
import { requireCustomer } from "@/lib/auth/customer-auth";
import { handleApiError } from "@/lib/http";

/** Authenticated customer order detail with strict ownership enforcement. */
export async function GET(_req: Request, context: { params: Promise<{ orderNumber: string }> }) {
  try {
    const customer = await requireCustomer();
    const { orderNumber } = await context.params;
    const order = await getCustomerOrderByNumber(customer.id, orderNumber);
    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
