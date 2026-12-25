import { NextResponse } from "next/server";
import { createAdminProduct, listAdminProducts } from "@/features/products/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { adminProductListQuerySchema, createProductSchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    await requireAdminPermission("products:read");
    const url = new URL(req.url);
    const parsed = adminProductListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listAdminProducts(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("products:write");
    const body = await parseJsonBody(req, createProductSchema);
    const meta = getRequestMeta(req);

    const product = await createAdminProduct(body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ product }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
