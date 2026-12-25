import { redirect } from "next/navigation";
import AdminShell from "@/features/admin/admin-shell";
import { toSafeAdminDto } from "@/features/admin/types";
import { getCurrentAdmin } from "@/lib/auth/admin-auth";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    redirect("/admin/login");
  }

  return <AdminShell admin={toSafeAdminDto(admin)}>{children}</AdminShell>;
}
