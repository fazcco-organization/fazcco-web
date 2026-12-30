"use client";

import { useState } from "react";
import AdminContentManager from "@/features/cms/components/admin-content-manager";
import AdminFooterEditor from "@/features/cms/components/admin-footer-editor";
import AdminHomeEditor from "@/features/cms/components/admin-home-editor";
import AdminNavigationEditor from "@/features/cms/components/admin-navigation-editor";
import type { CmsPageDto } from "@/features/cms/pages";
import type { AdminSiteCmsBundle } from "@/features/cms/site-config-service";

type TabId = "homepage" | "navigation" | "footer" | "pages";

const TABS: { id: TabId; label: string }[] = [
  { id: "homepage", label: "Homepage" },
  { id: "navigation", label: "Navigation" },
  { id: "footer", label: "Footer" },
  { id: "pages", label: "Pages & Legal" },
];

export default function AdminContentWorkspace({
  initialPages,
  initialSiteCms,
}: {
  initialPages: CmsPageDto[];
  initialSiteCms: AdminSiteCmsBundle;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("homepage");

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Content management sections"
        className="flex flex-wrap gap-2 border-b border-ink/15 pb-3"
      >
        {TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-11 border px-4 text-sm font-semibold transition-colors ${
                selected
                  ? "border-olive bg-olive text-white"
                  : "border-ink/25 bg-paper text-ink hover:border-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "homepage" && (
        <AdminHomeEditor initialConfig={initialSiteCms.homeSections} />
      )}
      {activeTab === "navigation" && (
        <AdminNavigationEditor initialConfig={initialSiteCms.navigation} />
      )}
      {activeTab === "footer" && (
        <AdminFooterEditor initialConfig={initialSiteCms.footer} />
      )}
      {activeTab === "pages" && (
        <AdminContentManager initialPages={initialPages} />
      )}
    </div>
  );
}
