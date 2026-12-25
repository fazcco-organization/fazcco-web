import { NextResponse } from "next/server";
import { listVariantMovements } from "@/features/inventory/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { ValidationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";
import { inventoryMovementsQuerySchema } from "@/lib/validation/schemas";

type Context = { params: Promise<{ variantPublicId: string }> };

export async function GET(req: Request, { params }: Context) {
  try {
    await requireAdminPermission("inventory:read");
    const { variantPublicId } = await params;
    const url = new URL(req.url);
    const parsed = inventoryMovementsQuerySchema.safeParse({
      reasonGroup: url.searchParams.get("reasonGroup") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listVariantMovements(variantPublicId, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
