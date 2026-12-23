import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { adminSections } from "@/features/admin/sections";

type Params = Promise<{ section: string }>;

export const dynamicParams = false;
export function generateStaticParams() {
  return adminSections.map((s) => ({ section: s.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { section } = await params;
  return { title: adminSections.find((s) => s.slug === section)?.label ?? "Admin" };
}

export default async function AdminSectionPage({ params }: { params: Params }) {
  const { section } = await params;
  const s = adminSections.find((x) => x.slug === section);
  if (!s) notFound();
  return (
    <>
      <h1 className="font-display text-4xl leading-tight tracking-[-.03em] sm:text-5xl">{s.label}</h1>
      <p className="mt-2 text-sm">{s.summary}</p>
      <div className="mt-8 max-w-2xl border border-ink/20 bg-paper p-5">
        <p className="text-xs font-semibold uppercase tracking-widest">Planned for the admin phase</p>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
          {s.scope.map((x) => <li key={x}>{x}</li>)}
        </ul>
      </div>
    </>
  );
}
