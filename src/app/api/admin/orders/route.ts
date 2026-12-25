import { NextResponse } from "next/server";
import { listAdminOrders } from "@/features/orders/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { ValidationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";
import { adminOrderListQuerySchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    await requireAdminPermission("orders:read");
    const url = new URL(req.url);
    const parsed = adminOrderListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      paymentStatus: url.searchParams.get("paymentStatus") ?? undefined,
      dateFrom: url.searchParams.get("dateFrom") ?? undefined,
      dateTo: url.searchParams.get("dateTo") ?? undefined,
      sort: url.searchParams.get("sort") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listAdminOrders(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
