import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";
import { listCategories, listProducts } from "@/features/products/queries";

export const dynamic = "force-dynamic";

const staticPaths = ["/", "/products", "/about", "/contact", "/track-order", "/shipping-policy", "/returns-refunds", "/privacy-policy", "/terms"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = staticPaths.map((p) => ({ url: `${siteConfig.url}${p}` }));
  const [result, categories] = await Promise.all([listProducts({ page: 1, pageSize: 1000 }), listCategories()]);
  if (categories.status === "ok") for (const c of categories.data) entries.push({ url: `${siteConfig.url}/categories/${c.slug}` });
  if (result.status === "ok") for (const p of result.data.items) entries.push({ url: `${siteConfig.url}/products/${p.slug}` });
  return entries;
}
