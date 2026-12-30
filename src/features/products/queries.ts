import "server-only";
import { classifyDbError, isDatabaseConfigured } from "@/lib/db";
import { areDevFixturesAllowed } from "@/lib/env";
import { getActiveProductBySlugRepo, getFeaturedProductsRepo, listActiveCategoriesRepo, listActiveProductsRepo } from "./repository";
import { defaultVariant, effectivePrice, type Category, type DataResult, type Product } from "./types";
import type { ProductSortOption } from "./sort";

/**
 * Single storefront catalogue data entry point.
 * - Uses Drizzle/MySQL whenever DATABASE_URL (or host+name) is configured.
 * - On DB failure, returns typed `unavailable` vs `error` — NEVER silently substitutes fixtures.
 * - Development fixtures are strictly gated to non-production when USE_DEV_FIXTURES=true AND no DB is configured.
 */

const UNAVAILABLE: DataResult<never> = {
  status: "unavailable",
  message: "The product catalogue is temporarily unavailable.",
};

const QUERY_ERROR: DataResult<never> = {
  status: "error",
  message: "Something went wrong while loading products.",
};

async function loadFixtureProducts(): Promise<Product[]> {
  const { fixtureProducts } = await import("@/dev-fixtures/products");
  return fixtureProducts;
}

export function catalogueIsFixtureBacked(): boolean {
  return !isDatabaseConfigured() && areDevFixturesAllowed();
}

function handleDbFailure(err: unknown): DataResult<never> {
  return classifyDbError(err) === "unavailable" ? UNAVAILABLE : QUERY_ERROR;
}

export async function listCategories(): Promise<DataResult<Category[]>> {
  if (isDatabaseConfigured()) {
    try {
      const data = await listActiveCategoriesRepo();
      return { status: "ok", data, source: "database" };
    } catch (err) {
      return handleDbFailure(err);
    }
  }
  if (!areDevFixturesAllowed()) return UNAVAILABLE;

  const products = await loadFixtureProducts();
  const seen = new Map<string, Category>();
  for (const p of products) seen.set(p.categorySlug, { slug: p.categorySlug, name: p.categoryName });
  return { status: "ok", data: [...seen.values()], source: "fixtures" };
}

export type ProductPage = { items: Product[]; total: number; page: number; pageSize: number };

export async function listProducts(opts: {
  categorySlug?: string;
  query?: string;
  sort?: ProductSortOption;
  page?: number;
  pageSize?: number;
}): Promise<DataResult<ProductPage & { catalogueEmpty: boolean }>> {
  if (isDatabaseConfigured()) {
    try {
      const data = await listActiveProductsRepo(opts);
      return { status: "ok", data, source: "database" };
    } catch (err) {
      return handleDbFailure(err);
    }
  }
  if (!areDevFixturesAllowed()) return UNAVAILABLE;

  const all = await loadFixtureProducts();
  const q = opts.query?.trim().toLowerCase();
  const filtered = all.filter(
    (p) =>
      (!opts.categorySlug || p.categorySlug === opts.categorySlug) &&
      (!q || `${p.name} ${p.step} ${p.categoryName} ${p.description}`.toLowerCase().includes(q)),
  );
  const sort = opts.sort ?? "featured";
  const sorted = [...filtered].sort((a, b) => {
    if (sort === "price_asc") {
      return effectivePrice(defaultVariant(a)) - effectivePrice(defaultVariant(b));
    }
    if (sort === "price_desc") {
      return effectivePrice(defaultVariant(b)) - effectivePrice(defaultVariant(a));
    }
    if (sort === "name_asc") {
      return a.name.localeCompare(b.name);
    }
    return 0;
  });
  const pageSize = opts.pageSize ?? 12;
  const page = Math.max(1, opts.page ?? 1);
  return {
    status: "ok",
    source: "fixtures",
    data: {
      items: sorted.slice((page - 1) * pageSize, page * pageSize),
      total: sorted.length,
      page,
      pageSize,
      catalogueEmpty: all.length === 0,
    },
  };
}

export async function getProductBySlug(slug: string): Promise<DataResult<Product | null>> {
  if (isDatabaseConfigured()) {
    try {
      const data = await getActiveProductBySlugRepo(slug);
      return { status: "ok", data, source: "database" };
    } catch (err) {
      return handleDbFailure(err);
    }
  }
  if (!areDevFixturesAllowed()) return UNAVAILABLE;

  const all = await loadFixtureProducts();
  return { status: "ok", source: "fixtures", data: all.find((p) => p.slug === slug) ?? null };
}

export async function getFeaturedProducts(limit = 8): Promise<DataResult<Product[]>> {
  if (isDatabaseConfigured()) {
    try {
      const data = await getFeaturedProductsRepo(limit);
      return { status: "ok", data, source: "database" };
    } catch (err) {
      return handleDbFailure(err);
    }
  }
  if (!areDevFixturesAllowed()) return UNAVAILABLE;

  const all = await loadFixtureProducts();
  return { status: "ok", source: "fixtures", data: all.slice(0, limit) };
}
