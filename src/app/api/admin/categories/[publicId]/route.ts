import { NextResponse } from "next/server";
import { deleteCategory, updateCategory } from "@/features/categories/service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { updateCategorySchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ publicId: string }> };

export async function PATCH(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("categories:write");
    const { publicId } = await params;
    const body = await parseJsonBody(req, updateCategorySchema);
    const meta = getRequestMeta(req);

    const category = await updateCategory(publicId, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ category });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: Context) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("categories:write");
    const { publicId } = await params;
    const meta = getRequestMeta(req);

    const result = await deleteCategory(publicId, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
