import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AdminNav from "@/features/admin/admin-nav";

export const metadata: Metadata = { title: { default: "Admin", template: "%s | FAZCCO Admin" }, robots: { index: false, follow: false } };

/**
 * Phase 1: layout shell only. There is NO authentication yet, so the shell is hidden in
 * production unless ADMIN_SHELL_PREVIEW=true. Phase 3 replaces this with a server-side
 * session + permission check on every admin route and action.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production" && process.env.ADMIN_SHELL_PREVIEW !== "true") notFound();
  return (
    <div className="min-h-dvh bg-linen lg:flex">
      <AdminNav />
      <main id="main" className="min-w-0 flex-1 px-4 py-8 sm:px-8 lg:px-10">
        <p role="note" className="mb-6 border border-gold/50 bg-paper p-3 text-sm">Preview shell. Sign-in and data modules arrive in the admin phase; nothing here is connected to a database.</p>
        {children}
      </main>
    </div>
  );
}
