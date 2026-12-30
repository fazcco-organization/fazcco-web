"use client";

import { useRouter } from "next/navigation";
import { PRODUCT_SORT_OPTIONS, type ProductSortOption } from "../sort";

export default function CatalogSortSelect({
  sort,
  basePath,
  query,
  categorySlug,
}: {
  sort: ProductSortOption;
  basePath: string;
  query?: string;
  categorySlug?: string;
}) {
  const router = useRouter();
  const isCategoryRoute = basePath.startsWith("/categories/");

  function handleChange(nextSort: string) {
    const sp = new URLSearchParams();
    if (query) sp.set("q", query);
    if (!isCategoryRoute && categorySlug) sp.set("category", categorySlug);
    if (nextSort && nextSort !== "featured") sp.set("sort", nextSort);
    const qs = sp.toString();
    router.push(qs ? `${basePath}?${qs}` : basePath);
  }

  return (
    <div className="flex items-center gap-2.5">
      <label htmlFor="catalog-sort" className="text-xs font-semibold uppercase tracking-[.14em] text-olive">
        Sort by
      </label>
      <select
        id="catalog-sort"
        value={sort}
        onChange={(e) => handleChange(e.target.value)}
        className="min-h-11 border border-olive/30 bg-paper px-3 py-2 text-sm font-medium text-ink focus-visible:outline-olive"
      >
        {PRODUCT_SORT_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
