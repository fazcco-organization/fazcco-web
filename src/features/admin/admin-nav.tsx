"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import Butterfly from "@/components/ui/butterfly";
import Icon from "@/components/ui/icon";
import { canAccessPermissions } from "@/lib/auth/permissions-client";
import { DASHBOARD_PERMISSIONS, getPermittedAdminSections } from "./sections";
import type { SafeAdminDto } from "./types";

type AdminNavProps = {
  admin: SafeAdminDto;
  mobileOpen: boolean;
  onCloseMobile: () => void;
};

function NavList({ admin, onNavigate }: { admin: SafeAdminDto; onNavigate?: () => void }) {
  const pathname = usePathname();
  const showDashboard = canAccessPermissions(admin, DASHBOARD_PERMISSIONS);
  const permittedSections = getPermittedAdminSections(admin);

  const items = [
    ...(showDashboard ? [{ href: "/admin", label: "Dashboard" }] : []),
    ...permittedSections.map((s) => ({ href: `/admin/${s.slug}`, label: s.label })),
  ];

  return (
    <ul className="grid gap-1">
      {items.map((item) => {
        const active = item.href === "/admin" ? pathname === "/admin" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center px-4 text-sm font-medium transition-colors ${
                active ? "bg-olive text-white" : "text-ink hover:bg-ink/10"
              }`}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Permission-aware admin navigation:
 * - Desktop: fixed-width left sidebar rail
 * - Mobile: accessible slide-over drawer with backdrop and Escape-to-close
 */
export default function AdminNav({ admin, mobileOpen, onCloseMobile }: AdminNavProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseMobile();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const brand = (
    <span className="flex items-center gap-2 font-editorial text-3xl tracking-[-.07em] text-ink">
      <Butterfly className="w-8 text-gold" />
      fazcco
    </span>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-ink/15 bg-paper lg:flex lg:h-dvh lg:flex-col">
        <div className="flex h-16 shrink-0 items-center border-b border-ink/15 px-6">
          <Link href="/admin" className="inline-flex items-center gap-2">
            {brand}
          </Link>
        </div>
        <nav aria-label="Admin navigation" className="flex-1 overflow-y-auto p-4">
          <NavList admin={admin} />
        </nav>
        <div className="shrink-0 border-t border-ink/15 p-4">
          <Link href="/" className="flex min-h-11 items-center gap-2 px-4 text-sm text-ink underline hover:text-olive">
            View storefront
            <Icon name="diagonal" className="size-4" />
          </Link>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Admin navigation drawer">
          <div className="fixed inset-0 bg-black/55" onClick={onCloseMobile} aria-hidden="true" />
          <div
            id="admin-mobile-drawer"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-ink/15 bg-paper shadow-lg"
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-ink/15 px-4">
              <Link href="/admin" onClick={onCloseMobile} className="inline-flex items-center gap-2">
                {brand}
              </Link>
              <button
                type="button"
                className="grid size-11 place-items-center text-ink hover:bg-ink/10"
                aria-label="Close navigation menu"
                onClick={onCloseMobile}
              >
                <Icon name="close" />
              </button>
            </div>
            <nav aria-label="Admin mobile navigation" className="flex-1 overflow-y-auto p-4">
              <NavList admin={admin} onNavigate={onCloseMobile} />
            </nav>
            <div className="shrink-0 border-t border-ink/15 p-4">
              <Link
                href="/"
                onClick={onCloseMobile}
                className="flex min-h-11 items-center gap-2 px-4 text-sm text-ink underline hover:text-olive"
              >
                View storefront
                <Icon name="diagonal" className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
