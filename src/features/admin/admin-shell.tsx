"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Butterfly from "@/components/ui/butterfly";
import Icon from "@/components/ui/icon";
import AdminNav from "./admin-nav";
import type { SafeAdminDto } from "./types";
import { adminType } from "./typography";

function formatRoleLabel(roleSlug: string): string {
  return roleSlug
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function AdminShell({ admin, children }: { admin: SafeAdminDto; children: ReactNode }) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/admin/auth/logout", { method: "POST" });
    } finally {
      router.replace("/admin/login");
      router.refresh();
    }
  }

  return (
    <div className="min-h-dvh bg-linen text-ink lg:flex lg:h-dvh lg:overflow-hidden">
      <AdminNav admin={admin} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div data-scroll-container="main" className="flex min-w-0 flex-1 flex-col lg:h-dvh lg:overflow-y-auto">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-ink/15 bg-paper/95 px-4 backdrop-blur-sm sm:px-8 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="grid size-11 shrink-0 place-items-center text-ink hover:bg-ink/10 lg:hidden"
              aria-label={mobileOpen ? "Close admin menu" : "Open admin menu"}
              aria-expanded={mobileOpen}
              aria-controls="admin-mobile-drawer"
              onClick={() => setMobileOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <Butterfly className="w-6 lg:hidden" />
            <span className={`hidden truncate sm:inline ${adminType.eyebrow}`}>
              Admin Console
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-3">
            <div className="hidden min-w-0 text-right sm:block">
              <p className="truncate text-sm font-semibold leading-tight text-ink">{admin.name}</p>
              <p className={`truncate ${adminType.meta}`}>{admin.email}</p>
            </div>
            <Badge tone="stone" uppercase={false} className="max-md:hidden whitespace-nowrap">
              {formatRoleLabel(admin.roleSlug)}
            </Badge>
            <Button
              variant="outline"
              onClick={handleLogout}
              disabled={signingOut}
              className="min-h-11 shrink-0 whitespace-nowrap px-4 py-2 text-xs sm:text-sm"
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:px-10">
          {children}
        </main>
      </div>
    </div>
  );
}
