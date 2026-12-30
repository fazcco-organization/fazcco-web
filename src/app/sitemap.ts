import type { MetadataRoute } from "next";
import { getSitemapEntries } from "@/features/seo/sitemap-service";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return getSitemapEntries();
}
