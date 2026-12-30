import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/shared/states";
import AdminUnauthorized from "@/features/admin/admin-unauthorized";
import { adminSections, canAccessAdminSection } from "@/features/admin/sections";
import { adminType } from "@/features/admin/typography";
import { requireAdmin } from "@/lib/auth/admin-auth";

type Params = Promise<{ section: string }>;

export const dynamicParams = false;
export function generateStaticParams() {
  return adminSections
    .filter(
      (s) =>
        s.slug !== "categories" &&
        s.slug !== "products" &&
        s.slug !== "inventory" &&
        s.slug !== "media" &&
        s.slug !== "orders" &&
        s.slug !== "shipping" &&
        s.slug !== "coupons" &&
        s.slug !== "customers" &&
        s.slug !== "content" &&
        s.slug !== "settings",
    )
    .map((s) => ({ section: s.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { section } = await params;
  return { title: adminSections.find((s) => s.slug === section)?.label ?? "Admin" };
}

export default async function AdminSectionPage({ params }: { params: Params }) {
  const { section } = await params;
  const s = adminSections.find((x) => x.slug === section);
  if (!s) notFound();

  const admin = await requireAdmin();
  if (!canAccessAdminSection(admin, s)) {
    return <AdminUnauthorized />;
  }

  return (
    <>
      <Breadcrumbs items={[{ href: "/admin", label: "Dashboard" }, { label: s.label }]} />
      <h1 className={adminType.pageTitle}>{s.label}</h1>
      <p className={adminType.pageSubtitle}>{s.summary}</p>
      <div className="mt-8 max-w-2xl border border-ink/20 bg-paper p-5">
        <p className={adminType.eyebrow}>Coming in Phase 3.2+</p>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
          {s.scope.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    </>
  );
}
