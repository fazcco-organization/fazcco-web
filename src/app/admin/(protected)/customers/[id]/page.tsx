import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { getAdminCustomerDetail, type AdminCustomerDetailDto } from "@/features/customers/admin-service";
import AdminCustomerDetail from "@/features/customers/components/admin-customer-detail";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";

export const metadata: Metadata = {
  title: "Customer details",
};

type Params = Promise<{ id: string }>;

export default async function AdminCustomerDetailPage({ params }: { params: Params }) {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "customers:read")) {
    return <AdminUnauthorized />;
  }

  const { id } = await params;

  let customer: AdminCustomerDetailDto | null = null;
  let dbUnavailable = false;

  try {
    customer = await getAdminCustomerDetail(decodeURIComponent(id));
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) {
      notFound();
    }
    if (classifyDbError(err) === "unavailable") {
      dbUnavailable = true;
    } else {
      throw err;
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs
          items={[
            { href: "/admin", label: "Dashboard" },
            { href: "/admin/customers", label: "Customers" },
            { label: customer?.name ?? "Details" },
          ]}
        />
        <h1 className={adminType.pageTitle}>Customer details</h1>
      </div>

      {dbUnavailable || !customer ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Customer details could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminCustomerDetail
          initialCustomer={customer}
          canWrite={hasAdminPermission(admin, "customers:write")}
        />
      )}
    </div>
  );
}
