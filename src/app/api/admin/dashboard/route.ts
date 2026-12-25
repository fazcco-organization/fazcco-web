import { NextResponse } from "next/server";
import { getAdminDashboardData } from "@/features/admin/dashboard";
import { requireAdminPermission } from "@/lib/auth/admin-auth";
import { handleApiError } from "@/lib/http";

export async function GET() {
  try {
    await requireAdminPermission("dashboard:read");
    const data = await getAdminDashboardData();
    return NextResponse.json({ dashboard: data });
  } catch (err) {
    return handleApiError(err);
  }
}
