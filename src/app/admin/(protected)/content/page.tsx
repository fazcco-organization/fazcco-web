import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import AdminContentWorkspace from "@/features/cms/components/admin-content-workspace";
import type { CmsPageDto } from "@/features/cms/pages";
import { listAdminCmsPages } from "@/features/cms/service";
import { getAdminSiteCmsBundle, type AdminSiteCmsBundle } from "@/features/cms/site-config-service";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Content Management",
};

export default async function AdminContentPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "content:write")) {
    return <AdminUnauthorized />;
  }

  let initialPages: CmsPageDto[] | null = null;
  let initialSiteCms: AdminSiteCmsBundle | null = null;
  let dbUnavailable = false;

  try {
    [initialPages, initialSiteCms] = await Promise.all([
      listAdminCmsPages(),
      getAdminSiteCmsBundle(),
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Content" }]} />
        <h1 className={adminType.pageTitle}>Content Management</h1>
        <p className={adminType.pageSubtitle}>
          Manage homepage sections, header navigation, footer links, and editorial/legal pages.
        </p>
      </div>

      {dbUnavailable || !initialPages || !initialSiteCms ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>CMS content could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <AdminContentWorkspace initialPages={initialPages} initialSiteCms={initialSiteCms} />
      )}
    </div>
  );
}
