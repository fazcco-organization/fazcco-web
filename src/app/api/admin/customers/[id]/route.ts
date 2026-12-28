import { NextResponse } from "next/server";
import { getAdminCustomerDetail, setAdminCustomerStatus } from "@/features/customers/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { adminCustomerIdSchema, patchAdminCustomerStatusSchema } from "@/lib/validation/schemas";

type RouteContext = { params: Promise<{ id: string }> };

function parseCustomerId(raw: string): string {
  const parsed = adminCustomerIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid customer identifier.");
  }
  return parsed.data;
}

export async function GET(_req: Request, { params }: RouteContext) {
  try {
    await requireAdminPermission("customers:read");
    const { id: rawId } = await params;
    const id = parseCustomerId(rawId);

    const customer = await getAdminCustomerDetail(id);
    return NextResponse.json({ customer });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("customers:write");
    const { id: rawId } = await params;
    const id = parseCustomerId(rawId);

    await enforceRateLimit({
      scope: "admin_customer_status",
      identifier: admin.publicId,
      maxRequests: 30,
      windowMs: 15 * 60_000,
    });

    const body = await parseJsonBody(req, patchAdminCustomerStatusSchema);
    const meta = getRequestMeta(req);

    const result = await setAdminCustomerStatus(id, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
