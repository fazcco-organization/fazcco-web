import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listAdminCoupons, type AdminCouponListResult } from "@/features/coupons/admin-service";
import AdminCouponsManager from "@/features/coupons/components/admin-coupons-manager";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Coupons",
};

export default async function AdminCouponsPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "coupons:write")) {
    return <AdminUnauthorized />;
  }

  let initialData: AdminCouponListResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await listAdminCoupons({ page: 1, pageSize: 20 });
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Coupons" }]} />
        <h1 className={adminType.pageTitle}>Coupons</h1>
        <p className={adminType.pageSubtitle}>
          Create and manage percentage or fixed-amount discount codes, validity windows, and redemption limits.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Coupons could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminCouponsManager initialData={initialData} />
      )}
    </div>
  );
}
