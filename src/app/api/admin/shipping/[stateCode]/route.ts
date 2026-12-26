import { NextResponse } from "next/server";
import { patchAdminShippingRule, upsertAdminShippingRule } from "@/features/shipping/admin-service";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { ValidationError } from "@/lib/errors";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { patchShippingRuleSchema, shippingStateCodeSchema, upsertShippingRuleSchema } from "@/lib/validation/schemas";

type RouteContext = { params: Promise<{ stateCode: string }> };

function parseStateCode(raw: string): string {
  const parsed = shippingStateCodeSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Please select a valid Indian state or union territory.");
  }
  return parsed.data;
}

export async function PUT(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("shipping:write");
    const { stateCode: rawStateCode } = await params;
    const stateCode = parseStateCode(rawStateCode);
    const body = await parseJsonBody(req, upsertShippingRuleSchema);
    const meta = getRequestMeta(req);

    const rule = await upsertAdminShippingRule(stateCode, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ rule });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdminPermission("shipping:write");
    const { stateCode: rawStateCode } = await params;
    const stateCode = parseStateCode(rawStateCode);
    const body = await parseJsonBody(req, patchShippingRuleSchema);
    const meta = getRequestMeta(req);

    const rule = await patchAdminShippingRule(stateCode, body, {
      adminPublicId: admin.publicId,
      ip: meta.ip,
    });

    return NextResponse.json({ rule });
  } catch (err) {
    return handleApiError(err);
  }
}
