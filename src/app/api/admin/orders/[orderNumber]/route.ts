import { NextResponse } from "next/server";
import { getAdminOrderDetail } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { ValidationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";

type Context = { params: Promise<{ orderNumber: string }> };

export async function GET(_req: Request, { params }: Context) {
  try {
    await requireAdminPermission("orders:read");
    const { orderNumber } = await params;
    const trimmed = orderNumber.trim();
    if (!trimmed || trimmed.length > 32) {
      throw new ValidationError("Invalid order number.");
    }

    const order = await getAdminOrderDetail(trimmed);
    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
