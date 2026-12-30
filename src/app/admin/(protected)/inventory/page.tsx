import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listAdminInventory, type AdminInventoryListResult } from "@/features/inventory/admin-service";
import AdminInventoryManager from "@/features/inventory/components/admin-inventory-manager";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Inventory",
};

export default async function AdminInventoryPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "inventory:read")) {
    return <AdminUnauthorized />;
  }

  const canWrite = hasAdminPermission(admin, "inventory:write");
  let initialData: AdminInventoryListResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await listAdminInventory({ page: 1, pageSize: 25 });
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Inventory" }]} />
        <h1 className={adminType.pageTitle}>Inventory</h1>
        <p className={adminType.pageSubtitle}>
          Track on-hand, reserved, and available stock per variant with audited adjustments.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Inventory could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminInventoryManager initialData={initialData} canWrite={canWrite} />
      )}
    </div>
  );
}
