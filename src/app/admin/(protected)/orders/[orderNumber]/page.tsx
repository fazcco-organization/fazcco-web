import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { getAdminOrderDetail, type AdminOrderDetailDto } from "@/features/orders/admin-service";
import AdminOrderDetail from "@/features/orders/components/admin-order-detail";
import { sanitizeOrdersReturnQuery } from "@/features/orders/order-list-url";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";

type Params = Promise<{ orderNumber: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  title: "Order Detail",
};

export default async function AdminOrderDetailPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "orders:read")) {
    return <AdminUnauthorized />;
  }

  const canWrite = hasAdminPermission(admin, "orders:write");
  const canRefund = hasAdminPermission(admin, "orders:refund");
  const { orderNumber } = await params;
  const resolvedSearch = await searchParams;
  const rawReturnTo = Array.isArray(resolvedSearch.returnTo) ? resolvedSearch.returnTo[0] : resolvedSearch.returnTo;
  const safeReturnQuery = sanitizeOrdersReturnQuery(rawReturnTo);
  const backHref = safeReturnQuery ? `/admin/orders?${safeReturnQuery}` : "/admin/orders";

  let order: AdminOrderDetailDto | null = null;
  let missing = false;
  let dbUnavailable = false;

  try {
    order = await getAdminOrderDetail(orderNumber);
  } catch (err) {
    if (err instanceof NotFoundError) {
      missing = true;
    } else if (classifyDbError(err) === "unavailable") {
      dbUnavailable = true;
    } else {
      throw err;
    }
  }

  if (missing) notFound();

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { href: "/admin", label: "Dashboard" },
          { href: backHref, label: "Orders" },
          { label: order?.orderNumber ?? orderNumber },
        ]}
      />

      {dbUnavailable || !order ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Order details could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminOrderDetail initialOrder={order} canWrite={canWrite} canRefund={canRefund} backHref={backHref} />
      )}
    </div>
  );
}
