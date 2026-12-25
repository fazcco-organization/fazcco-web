import { NextResponse } from "next/server";
import { toSafeAdminDto } from "@/features/admin/types";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { handleApiError } from "@/lib/http";

export async function GET() {
  try {
    const admin = await requireAdmin();
    return NextResponse.json({ admin: toSafeAdminDto(admin) });
  } catch (err) {
    return handleApiError(err);
  }
}
