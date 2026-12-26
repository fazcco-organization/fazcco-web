import { NextResponse } from "next/server";
import { deleteAdminCoupon, getAdminCouponByPublicId, patchAdminCoupon } from "@/features/coupons/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { couponPublicIdSchema, patchAdminCouponSchema } from "@/lib/validation/schemas";

type RouteContext = { params: Promise<{ publicId: string }> };

function parsePublicId(raw: string): string {
  const parsed = couponPublicIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid coupon identifier.");
  }
  return parsed.data;
}

export async function GET(_req: Request, { params }: RouteContext) {
  try {
    await requireAdminPermission("coupons:write");
    const { publicId: rawPublicId } = await params;
    const publicId = parsePublicId(rawPublicId);

    const coupon = await getAdminCouponByPublicId(publicId);
    return NextResponse.json({ coupon });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("coupons:write");
    const { publicId: rawPublicId } = await params;
    const publicId = parsePublicId(rawPublicId);
    const body = await parseJsonBody(req, patchAdminCouponSchema);
    const meta = getRequestMeta(req);

    const coupon = await patchAdminCoupon(publicId, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ coupon });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("coupons:write");
    const { publicId: rawPublicId } = await params;
    const publicId = parsePublicId(rawPublicId);
    const meta = getRequestMeta(req);

    const result = await deleteAdminCoupon(publicId, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
