import { NextResponse } from "next/server";
import { canAccessPermissions } from "@/features/admin/sections";
import { createCategory, listAdminCategories, listMediaPickerOptions } from "@/features/categories/service";
import { requireAdmin, requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { AuthorizationError, ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { categoryListQuerySchema, createCategorySchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin();
    if (!canAccessPermissions(admin, ["categories:write", "products:read"])) {
      throw new AuthorizationError("Missing required permission to view categories.");
    }

    const url = new URL(req.url);
    const parsed = categoryListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const [result, mediaOptions] = await Promise.all([
      listAdminCategories(parsed.data),
      canAccessPermissions(admin, ["categories:write"]) ? listMediaPickerOptions() : Promise.resolve([]),
    ]);

    return NextResponse.json({ ...result, mediaOptions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("categories:write");
    const body = await parseJsonBody(req, createCategorySchema);
    const meta = getRequestMeta(req);

    const category = await createCategory(body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
