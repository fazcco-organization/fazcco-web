import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { canAccessPermissions } from "@/features/admin/sections";
import { adminType } from "@/features/admin/typography";
import CategoriesManager from "@/features/categories/categories-manager";
import {
  listAdminCategories,
  listMediaPickerOptions,
  type CategoryListResult,
  type MediaPickerOption,
} from "@/features/categories/service";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Categories",
};

export default async function AdminCategoriesPage() {
  const admin = await requireAdmin();
  if (!canAccessPermissions(admin, ["categories:write", "products:read"])) {
    return <AdminUnauthorized />;
  }

  const canWrite = hasAdminPermission(admin, "categories:write");
  let initialData: CategoryListResult | null = null;
  let mediaOptions: MediaPickerOption[] = [];
  let dbUnavailable = false;

  try {
    const [categoriesResult, media] = await Promise.all([
      listAdminCategories({ page: 1, pageSize: 25 }),
      canWrite ? listMediaPickerOptions() : Promise.resolve([]),
    ]);
    initialData = categoriesResult;
    mediaOptions = media;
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Categories" }]} />
        <h1 className={adminType.pageTitle}>Categories</h1>
        <p className={adminType.pageSubtitle}>
          Organise how products are grouped, ordered, and displayed across the storefront.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Categories could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <CategoriesManager initialData={initialData} mediaOptions={mediaOptions} canWrite={canWrite} />
      )}
    </div>
  );
}
