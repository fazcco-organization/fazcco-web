import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { canAccessPermissions } from "@/features/admin/sections";
import { adminType } from "@/features/admin/typography";
import MediaLibraryManager from "@/features/media/components/media-library-manager";
import { listMediaAssets, type MediaListResult } from "@/features/media/service";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Media",
};

export default async function AdminMediaPage() {
  const admin = await requireAdmin();
  if (!canAccessPermissions(admin, ["products:write", "content:write"])) {
    return <AdminUnauthorized />;
  }

  let initialData: MediaListResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await listMediaAssets({ page: 1, pageSize: 24 });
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Media" }]} />
        <h1 className={adminType.pageTitle}>Media Library</h1>
        <p className={adminType.pageSubtitle}>
          Upload, inspect, and manage Cloudinary product and editorial images.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Media assets could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <MediaLibraryManager initialData={initialData} canWrite={true} />
      )}
    </div>
  );
}
