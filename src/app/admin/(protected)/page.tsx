import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { getAdminDashboardData, type AdminDashboardData } from "@/features/admin/dashboard";
import AdminDashboardView from "@/features/admin/dashboard-view";
import { canAccessPermissions, DASHBOARD_PERMISSIONS } from "@/features/admin/sections";
import { adminType } from "@/features/admin/typography";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { classifyDbError } from "@/lib/db";

export default async function AdminDashboardPage() {
  const admin = await requireAdmin();
  if (!canAccessPermissions(admin, DASHBOARD_PERMISSIONS)) {
    return <AdminUnauthorized />;
  }

  let data: AdminDashboardData | null = null;
  let dbUnavailable = false;

  try {
    data = await getAdminDashboardData();
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      dbUnavailable = true;
    } else {
      throw err;
    }
  }

  if (dbUnavailable || !data) {
    return (
      <>
        <Breadcrumbs items={[{ label: "Dashboard" }]} />
        <h1 className={adminType.pageTitle}>Dashboard</h1>
        <div className="mt-6 border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Live store metrics could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      </>
    );
  }

  return <AdminDashboardView admin={admin} data={data} />;
}
