import { NextResponse } from "next/server";
import { listAdminInventory } from "@/features/inventory/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { ValidationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";
import { adminInventoryListQuerySchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    await requireAdminPermission("inventory:read");
    const url = new URL(req.url);
    const parsed = adminInventoryListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      stockStatus: url.searchParams.get("stockStatus") ?? undefined,
      sort: url.searchParams.get("sort") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listAdminInventory(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
