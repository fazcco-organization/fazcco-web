import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import { listMediaPickerOptions, type MediaPickerOption } from "@/features/categories/service";
import {
  getAdminProductDetail,
  listAdminCategoryOptions,
  type AdminProductDetailDto,
} from "@/features/products/admin-service";
import AdminProductForm from "@/features/products/components/admin-product-form";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";

type Params = Promise<{ publicId: string }>;

export const metadata: Metadata = {
  title: "Edit Product",
};

export default async function AdminEditProductPage({ params }: { params: Params }) {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "products:read")) {
    return <AdminUnauthorized />;
  }

  const canWrite = hasAdminPermission(admin, "products:write");
  const { publicId } = await params;

  let product: AdminProductDetailDto | null = null;
  let categoryOptions: { publicId: string; name: string; slug: string; isActive: boolean }[] = [];
  let mediaOptions: MediaPickerOption[] = [];
  let dbUnavailable = false;
  let missing = false;

  try {
    [product, categoryOptions, mediaOptions] = await Promise.all([
      getAdminProductDetail(publicId),
      listAdminCategoryOptions(),
      canWrite ? listMediaPickerOptions() : Promise.resolve([]),
    ]);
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
      <div>
        <Breadcrumbs
          items={[
            { href: "/admin", label: "Dashboard" },
            { href: "/admin/products", label: "Products" },
            { label: product?.name ?? "Product" },
          ]}
        />
        <h1 className={adminType.pageTitle}>
          {product?.name ?? "Product"}
        </h1>
      </div>

      {dbUnavailable || !product ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Product details could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminProductForm
          product={product}
          categoryOptions={categoryOptions}
          mediaOptions={mediaOptions}
          canWrite={canWrite}
        />
      )}
    </div>
  );
}
