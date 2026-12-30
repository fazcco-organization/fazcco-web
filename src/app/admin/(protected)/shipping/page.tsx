import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listAdminShippingRules, type AdminShippingListResult } from "@/features/shipping/admin-service";
import AdminShippingManager from "@/features/shipping/components/admin-shipping-manager";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Shipping",
};

export default async function AdminShippingPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "shipping:write")) {
    return <AdminUnauthorized />;
  }

  let initialData: AdminShippingListResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await listAdminShippingRules();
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Shipping" }]} />
        <h1 className={adminType.pageTitle}>Shipping</h1>
        <p className={adminType.pageSubtitle}>
          Manage state-wise shipping charges, free-shipping thresholds, and delivery availability across India.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Shipping rules could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminShippingManager initialData={initialData} />
      )}
    </div>
  );
}
