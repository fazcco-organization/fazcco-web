import Link from "next/link";
import Pagination from "@/components/ui/pagination";
import { CatalogueError, CatalogueUnavailable, StatePanel } from "@/components/shared/states";
import { listCategories, listProducts } from "../queries";
import type { ProductSortOption } from "../sort";
import CatalogSortSelect from "./catalog-sort-select";
import ProductGrid from "./product-grid";

const PAGE_SIZE = 12;

/** Shared by /products, /categories/[slug], and /search. */
export default async function CatalogView({
  categorySlug,
  query,
  sort = "featured",
  page,
  basePath,
}: {
  categorySlug?: string;
  query?: string;
  sort?: ProductSortOption;
  page: number;
  basePath: string;
}) {
  const [result, categories] = await Promise.all([
    listProducts({ categorySlug, query, sort, page, pageSize: PAGE_SIZE }),
    listCategories(),
  ]);

  if (result.status === "unavailable") return <CatalogueUnavailable />;
  if (result.status === "error") return <CatalogueError />;

  const { items, total, catalogueEmpty } = result.data;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isCategoryRoute = basePath.startsWith("/categories/");
  const pill =
    "inline-flex min-h-11 items-center rounded-full border border-olive/30 px-4 py-2 text-sm font-semibold transition-colors";

  const hrefFor = (slug?: string) => {
    const sp = new URLSearchParams();
    if (query) sp.set("q", query);
    if (sort !== "featured") sp.set("sort", sort);

    if (isCategoryRoute) {
      const targetPath = slug ? `/categories/${slug}` : "/products";
      const qs = sp.toString();
      return qs ? `${targetPath}?${qs}` : targetPath;
    }

    if (slug) sp.set("category", slug);
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const paginationParams: Record<string, string | undefined> = {
    q: query,
    sort: sort !== "featured" ? sort : undefined,
    ...(isCategoryRoute ? {} : { category: categorySlug }),
  };

  return (
    <>
      {categories.status === "ok" && categories.data.length > 0 && (
        <nav aria-label="Filter products by category" className="mb-6 mt-7 flex flex-wrap gap-2">
          <Link
            href={hrefFor()}
            aria-current={!categorySlug ? "true" : undefined}
            className={`${pill} ${!categorySlug ? "bg-olive text-white" : "hover:bg-paper"}`}
          >
            All skincare
          </Link>
          {categories.data.map((c) => (
            <Link
              key={c.slug}
              href={hrefFor(c.slug)}
              aria-current={categorySlug === c.slug ? "true" : undefined}
              className={`${pill} ${categorySlug === c.slug ? "bg-olive text-white" : "hover:bg-paper"}`}
            >
              {c.name}
            </Link>
          ))}
        </nav>
      )}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <p aria-live="polite" className="text-sm">
          {total} {total === 1 ? "product" : "products"}
          {query ? ` for “${query}”` : ""}
        </p>
        {!catalogueEmpty && total > 1 && (
          <CatalogSortSelect
            sort={sort}
            basePath={basePath}
            query={query}
            categorySlug={categorySlug}
          />
        )}
      </div>

      {catalogueEmpty ? (
        <StatePanel title="No products are available yet" action={{ href: "/", label: "Back to home" }}>
          <p>We&apos;re preparing the collection. Please check back soon.</p>
        </StatePanel>
      ) : items.length === 0 ? (
        <StatePanel
          icon="search"
          title={query ? `No results for “${query}”` : "Nothing in this category yet"}
          action={{ href: "/products", label: "Browse all skincare" }}
        >
          <p>Try a different word, such as a routine step (cleanse, tone) or product type.</p>
        </StatePanel>
      ) : (
        <>
          <ProductGrid products={items} />
          <Pagination
            page={Math.min(page, totalPages)}
            totalPages={totalPages}
            basePath={basePath}
            params={paginationParams}
          />
        </>
      )}
    </>
  );
}
