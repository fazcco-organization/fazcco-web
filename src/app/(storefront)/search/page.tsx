import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import CatalogView from "@/features/products/components/catalog-view";
import { parseProductSort } from "@/features/products/sort";

export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

type SP = Promise<{ q?: string; category?: string; sort?: string; page?: string }>;

export default async function SearchPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 100);
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const sort = parseProductSort(sp.sort);
  return (
    <div className="bg-linen">
      <PageFrame eyebrow="Search" title={q ? `Results for “${q}”` : "Search the collection"}>
        <form action="/search" role="search" className="mt-7 flex max-w-xl gap-2">
          <label htmlFor="q" className="sr-only">Search products</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Face wash, serum, night care…" maxLength={100} className="min-h-12 min-w-0 flex-1 border border-ink/30 bg-white/60 px-4 text-base" />
          <button type="submit" className="min-h-12 bg-olive px-5 text-sm font-semibold text-white hover:bg-ink">Search</button>
        </form>
        {q ? <CatalogView query={q} categorySlug={sp.category} sort={sort} page={page} basePath="/search" /> : <p className="mt-8 text-sm">Type a product name, a routine step or a product type.</p>}
      </PageFrame>
    </div>
  );
}
