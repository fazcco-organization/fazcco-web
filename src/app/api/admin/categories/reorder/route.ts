import { NextResponse } from "next/server";
import { reorderCategories } from "@/features/categories/service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { reorderCategoriesSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("categories:write");
    const body = await parseJsonBody(req, reorderCategoriesSchema);
    const meta = getRequestMeta(req);

    await reorderCategories(body.items, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
