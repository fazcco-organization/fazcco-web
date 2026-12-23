import { adminSections } from "@/features/admin/sections";
import Link from "next/link";

const metrics = ["Total orders", "Total revenue", "Pending orders", "Processing", "Shipped", "Delivered", "Cancelled", "Pending payments"];

export default function AdminDashboard() {
  return (
    <>
      <h1 className="font-display text-4xl leading-tight tracking-[-.03em] sm:text-5xl">Dashboard</h1>
      <p className="mt-2 text-sm">Every figure below will come from live database queries. No data source is connected yet, so no numbers are shown.</p>
      <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {metrics.map((m) => (
          <li key={m} className="min-w-0 border border-ink/20 bg-paper p-4">
            <p className="text-xs font-semibold uppercase tracking-widest">{m}</p>
            <p className="mt-3 font-display text-3xl" aria-label="No data">—</p>
            <p className="mt-1 text-xs text-ink/70">Not connected</p>
          </li>
        ))}
      </ul>
      <h2 className="mb-3 mt-12 font-display text-2xl">Modules</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {adminSections.map((s) => (
          <li key={s.slug}><Link href={`/admin/${s.slug}`} className="block h-full border border-ink/20 bg-paper p-4 hover:border-olive"><span className="block font-semibold">{s.label}</span><span className="mt-1 block text-sm">{s.summary}</span></Link></li>
        ))}
      </ul>
    </>
  );
}
