import { NextResponse } from "next/server";
import { createAdminCoupon, listAdminCoupons } from "@/features/coupons/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { adminCouponListQuerySchema, createAdminCouponSchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    await requireAdminPermission("coupons:write");

    const url = new URL(req.url);
    const parsed = adminCouponListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listAdminCoupons(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("coupons:write");
    const body = await parseJsonBody(req, createAdminCouponSchema);
    const meta = getRequestMeta(req);

    const coupon = await createAdminCoupon(body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ coupon }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
