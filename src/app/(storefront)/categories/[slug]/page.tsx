import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/layout/page-frame";
import { Breadcrumbs, CatalogueError, CatalogueUnavailable } from "@/components/shared/states";
import CatalogView from "@/features/products/components/catalog-view";
import { listCategories } from "@/features/products/queries";

type Params = Promise<{ slug: string }>;
type SP = Promise<{ page?: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const cats = await listCategories();
  if (cats.status !== "ok") return { title: "Category", robots: { index: false } };
  const cat = cats.data.find((c) => c.slug === slug);
  if (!cat) return { title: "Category", robots: { index: false } };
  return {
    title: cat.name,
    description: `Browse FAZCCO ${cat.name.toLowerCase()} skincare products.`,
    alternates: { canonical: `/categories/${cat.slug}` },
  };
}

export default async function CategoryPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  const [{ slug }, sp, cats] = await Promise.all([params, searchParams, listCategories()]);
  if (cats.status === "unavailable") return <div className="bg-linen"><PageFrame eyebrow="Category" title="Skincare"><CatalogueUnavailable /></PageFrame></div>;
  if (cats.status === "error") return <div className="bg-linen"><PageFrame eyebrow="Category" title="Skincare"><CatalogueError /></PageFrame></div>;
  const cat = cats.data.find((c) => c.slug === slug);
  if (!cat) notFound();
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  return (
    <div className="bg-linen">
      <PageFrame eyebrow="Category" title={cat.name}>
        <div className="mt-4"><Breadcrumbs items={[{ href: "/products", label: "Skincare" }, { label: cat.name }]} /></div>
        <CatalogView categorySlug={cat.slug} page={page} basePath="/products" />
      </PageFrame>
    </div>
  );
}
