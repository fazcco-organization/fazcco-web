import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listAdminCustomers, type AdminCustomerListResult } from "@/features/customers/admin-service";
import AdminCustomersManager from "@/features/customers/components/admin-customers-manager";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Customers",
};

export default async function AdminCustomersPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "customers:read")) {
    return <AdminUnauthorized />;
  }

  let initialData: AdminCustomerListResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await listAdminCustomers({ page: 1, pageSize: 20 });
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      dbUnavailable = true;
    } else {
      throw err;
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Customers" }]} />
        <h1 className={adminType.pageTitle}>Customers</h1>
        <p className={adminType.pageSubtitle}>
          View registered customer accounts and guest checkout customers, their order history, and account status.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Customers could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminCustomersManager initialData={initialData} />
      )}
    </div>
  );
}
