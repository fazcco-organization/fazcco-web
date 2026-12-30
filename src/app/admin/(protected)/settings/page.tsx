import type { Metadata } from "next";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminType } from "@/features/admin/typography";
import StoreProfileEditor from "@/features/settings/components/store-profile-editor";
import { getAdminStoreProfile, type AdminStoreProfileResult } from "@/features/settings/service";
import { requireAdmin } from "@/lib/auth/admin-auth";
import { hasAdminPermission } from "@/lib/auth/permissions";
import { classifyDbError } from "@/lib/db";

export const metadata: Metadata = {
  title: "Store Settings",
};

export default async function AdminSettingsPage() {
  const admin = await requireAdmin();
  if (!hasAdminPermission(admin, "settings:write")) {
    return <AdminUnauthorized />;
  }

  let initialData: AdminStoreProfileResult | null = null;
  let dbUnavailable = false;

  try {
    initialData = await getAdminStoreProfile();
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
        <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: "Store Settings" }]} />
        <h1 className={adminType.pageTitle}>Store Settings</h1>
        <p className={adminType.pageSubtitle}>
          Manage FAZCCO&apos;s official business details, customer care contacts, location, and social links.
        </p>
      </div>

      {dbUnavailable || !initialData ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Database unavailable">
            <p>Store settings could not be loaded right now. Please try again in a few moments.</p>
          </StatePanel>
        </div>
      ) : (
        <StoreProfileEditor initialData={initialData} />
      )}
    </div>
  );
}
