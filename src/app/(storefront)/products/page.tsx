import type { Metadata } from "next";
import CatalogView from "@/features/products/components/catalog-view";
import { PageFrame } from "@/components/layout/page-frame";
import { BrandWordmark } from "@/components/ui/brand-logo";

export const metadata: Metadata = {
  title: "Skincare essentials",
  description: "Browse the FAZCCO collection: cleansers, toners, moisturizers, masks and treatments.",
  alternates: { canonical: "/products" },
};

type SP = Promise<{ category?: string; page?: string }>;

export default async function ProductsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  return (
    <div className="bg-linen">
      <PageFrame eyebrow={<>The <BrandWordmark /> collection</>} title="Skincare essentials">
        <CatalogView categorySlug={sp.category} page={page} basePath="/products" />
      </PageFrame>
    </div>
  );
}
