import { NextResponse } from "next/server";
import { deleteAdminProduct, getAdminProductDetail, updateAdminProduct } from "@/features/products/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { updateProductSchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ publicId: string }> };

export async function GET(_req: Request, { params }: Context) {
  try {
    await requireAdminPermission("products:read");
    const { publicId } = await params;
    const product = await getAdminProductDetail(publicId);
    return NextResponse.json({ product });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("products:write");
    const { publicId } = await params;
    const body = await parseJsonBody(req, updateProductSchema);
    const meta = getRequestMeta(req);

    const product = await updateAdminProduct(publicId, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ product });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("products:write");
    const { publicId } = await params;
    const meta = getRequestMeta(req);

    const result = await deleteAdminProduct(publicId, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
