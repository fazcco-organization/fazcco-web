import { NextResponse } from "next/server";
import { listAdminShippingRules } from "@/features/shipping/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { ValidationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";
import { adminShippingListQuerySchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    await requireAdminPermission("shipping:write");

    const url = new URL(req.url);
    const parsed = adminShippingListQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listAdminShippingRules(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
