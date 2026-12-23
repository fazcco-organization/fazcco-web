import "server-only";
import type { Category, DataResult, Product } from "./types";

/**
 * Storefront read API. Phase 1: there is no database yet, so this returns either
 * clearly-labelled development fixtures (USE_DEV_FIXTURES=true) or an `unavailable`
 * result. Phase 2 replaces the body with repository calls; callers do not change.
 */

const fixturesEnabled = () => process.env.USE_DEV_FIXTURES === "true";

const UNAVAILABLE: DataResult<never> = {
  status: "unavailable",
  message: "The product catalogue is not connected yet.",
};

async function allProducts(): Promise<DataResult<Product[]>> {
  if (!fixturesEnabled()) return UNAVAILABLE;
  const { fixtureProducts } = await import("@/dev-fixtures/products");
  return { status: "ok", data: fixtureProducts, source: "fixtures" };
}

export function catalogueIsFixtureBacked(): boolean {
  return fixturesEnabled();
}

export async function listCategories(): Promise<DataResult<Category[]>> {
  const result = await allProducts();
  if (result.status !== "ok") return result;
  const seen = new Map<string, Category>();
  for (const p of result.data) seen.set(p.categorySlug, { slug: p.categorySlug, name: p.categoryName });
  return { status: "ok", data: [...seen.values()], source: result.source };
}

export type ProductPage = { items: Product[]; total: number; page: number; pageSize: number };

export async function listProducts(opts: { categorySlug?: string; query?: string; page?: number; pageSize?: number }): Promise<DataResult<ProductPage & { catalogueEmpty: boolean }>> {
  const result = await allProducts();
  if (result.status !== "ok") return result;
  const q = opts.query?.trim().toLowerCase();
  const filtered = result.data.filter(
    (p) =>
      (!opts.categorySlug || p.categorySlug === opts.categorySlug) &&
      (!q || `${p.name} ${p.step} ${p.categoryName} ${p.description}`.toLowerCase().includes(q)),
  );
  const pageSize = opts.pageSize ?? 12;
  const page = Math.max(1, opts.page ?? 1);
  return {
    status: "ok",
    source: result.source,
    data: {
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: filtered.length,
      page,
      pageSize,
      catalogueEmpty: result.data.length === 0,
    },
  };
}

export async function getProductBySlug(slug: string): Promise<DataResult<Product | null>> {
  const result = await allProducts();
  if (result.status !== "ok") return result;
  return { status: "ok", source: result.source, data: result.data.find((p) => p.slug === slug) ?? null };
}

export async function getFeaturedProducts(limit = 8): Promise<DataResult<Product[]>> {
  const result = await allProducts();
  if (result.status !== "ok") return result;
  return { status: "ok", source: result.source, data: result.data.slice(0, limit) };
}
