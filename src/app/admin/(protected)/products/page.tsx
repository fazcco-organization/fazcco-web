import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import {
  listAdminCategoryOptions,
  listAdminProducts,
  type AdminProductListResult,
} from "@/features/products/admin-service";
import AdminProductsManager from "@/features/products/components/admin-products-manager";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Products",
};

export default async function AdminProductsPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "products:read")) {
    return <AdminUnauthorized />;
  }

  const canWrite = hasAdminPermission(admin, "products:write");
  let initialData: AdminProductListResult | null = null;
  let categoryOptions: { publicId: string; name: string }[] = [];
  let dbUnavailable = false;

  try {
    const [productsRes, cats] = await Promise.all([
      listAdminProducts({ page: 1, pageSize: 25 }),
      listAdminCategoryOptions(),
    ]);
    initialData = productsRes;
    categoryOptions = cats.map((c) => ({ publicId: c.publicId, name: c.name }));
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Products" }]} />
        <h1 className={adminType.pageTitle}>Products</h1>
        <p className={adminType.pageSubtitle}>
          Manage catalogue products, variants, SKUs, INR pricing, and publishing status.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Products could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminProductsManager initialData={initialData} categoryOptions={categoryOptions} canWrite={canWrite} />
      )}
    </div>
  );
}
