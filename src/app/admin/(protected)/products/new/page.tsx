import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listMediaPickerOptions, type MediaPickerOption } from "@/features/categories/service";
import { listAdminCategoryOptions } from "@/features/products/admin-service";
import AdminProductForm from "@/features/products/components/admin-product-form";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "New Product",
};

export default async function AdminNewProductPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "products:write")) {
    return <AdminUnauthorized />;
  }

  let categoryOptions: { publicId: string; name: string; slug: string; isActive: boolean }[] = [];
  let mediaOptions: MediaPickerOption[] = [];
  let dbUnavailable = false;

  try {
    [categoryOptions, mediaOptions] = await Promise.all([
      listAdminCategoryOptions(),
      listMediaPickerOptions(),
    ]);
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
        <Breadcrumbs
          items={[
            { href: "/admin", label: "Dashboard" },
            { href: "/admin/products", label: "Products" },
            { label: "New product" },
          ]}
        />
        <h1 className={adminType.pageTitle}>New Product</h1>
        <p className={adminType.pageSubtitle}>
          Create a draft or active product with categories, variants, and INR pricing.
        </p>
      </div>

      {dbUnavailable ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Product options could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminProductForm categoryOptions={categoryOptions} mediaOptions={mediaOptions} canWrite={true} />
      )}
    </div>
  );
}
