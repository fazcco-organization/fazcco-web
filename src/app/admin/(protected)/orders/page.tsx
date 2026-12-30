import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listAdminOrders, type AdminOrderListResult } from "@/features/orders/admin-service";
import AdminOrdersManager from "@/features/orders/components/admin-orders-manager";
import { parseOrderListFiltersFromSearchParams } from "@/features/orders/order-list-url";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Orders",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "orders:read")) {
    return <AdminUnauthorized />;
  }

  const resolvedParams = await searchParams;
  const { filters, validationError } = parseOrderListFiltersFromSearchParams(resolvedParams);

  let initialData: AdminOrderListResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await listAdminOrders({
      q: filters.q || undefined,
      status: filters.status,
      paymentStatus: filters.paymentStatus,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      sort: filters.sort,
      page: filters.page,
      pageSize: filters.pageSize,
    });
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Orders" }]} />
        <h1 className={adminType.pageTitle}>Orders</h1>
        <p className={adminType.pageSubtitle}>
          Search, inspect, and manage customer and guest order fulfillment.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Orders could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminOrdersManager
          initialData={initialData}
          initialFilters={filters}
          initialValidationError={validationError}
          canWrite={hasAdminPermission(admin, "orders:write")}
        />
      )}
    </div>
  );
}
