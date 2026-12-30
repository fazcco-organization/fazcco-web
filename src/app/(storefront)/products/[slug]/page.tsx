import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs, CatalogueError, CatalogueUnavailable } from "@/components/shared/states";
import { frameClass } from "@/components/layout/page-frame";
import { siteConfig } from "@/config/site";
import ProductGallery from "@/features/products/components/product-gallery";
import ProductSupplementaryAccordions from "@/features/products/components/product-supplementary-accordions";
import PurchasePanel from "@/features/products/components/purchase-panel";
import { getProductBySlug } from "@/features/products/queries";
import { defaultVariant, effectivePrice } from "@/features/products/types";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const result = await getProductBySlug(slug);
  if (result.status !== "ok" || !result.data) return { title: "Product", robots: { index: false } };
  const p = result.data;
  return {
    title: p.name,
    description: p.description.slice(0, 160),
    alternates: { canonical: `/products/${p.slug}` },
    openGraph: { title: p.name, description: p.description.slice(0, 160), images: p.images[0] ? [p.images[0].url] : undefined },
  };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const result = await getProductBySlug(slug);
  if (result.status === "unavailable") return <div className={frameClass}><CatalogueUnavailable /></div>;
  if (result.status === "error") return <div className={frameClass}><CatalogueError /></div>;
  const product = result.data;
  if (!product) notFound();

  const variant = defaultVariant(product);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    sku: variant.sku,
    brand: { "@type": "Brand", name: siteConfig.name },
    image: product.images.map((i) => i.url),
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      price: (effectivePrice(variant) / 100).toFixed(2),
      availability: variant.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: `${siteConfig.url}/products/${product.slug}`,
    },
  };
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Skincare", item: `${siteConfig.url}/products` },
      { "@type": "ListItem", position: 2, name: product.name },
    ],
  };

  return (
    <section className={`${frameClass} pb-20 pt-6 sm:pb-28`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, crumbs]).replace(/</g, "\\u003c") }} />
      <Breadcrumbs items={[{ href: "/products", label: "Skincare" }, { label: product.name }]} />
      <div className="grid items-start gap-8 md:grid-cols-2 lg:gap-20">
        <ProductGallery name={product.name} slug={product.slug} packStyle={product.packStyle} tint={product.tint} images={product.images} />
        <div className="min-w-0">
          <p className="mb-4 text-sm font-semibold uppercase tracking-[.2em] text-olive">{product.step} / {variant.label}</p>
          <h1 className="font-display text-4xl leading-tight [overflow-wrap:anywhere] lg:text-6xl">{product.name}</h1>
          <PurchasePanel product={product} />
          <p className="my-6 max-w-md leading-7">{product.description}</p>
          <ProductSupplementaryAccordions
            ingredients={product.ingredients}
            howToUse={product.howToUse}
            additionalInfo={product.additionalInfo}
            faqs={product.faqs}
          />
          <p className="mt-6 border-t border-ink/20 pt-5 text-sm">Shipping and any taxes are calculated at checkout. See our <Link className="underline" href="/shipping-policy">shipping</Link> and <Link className="underline" href="/returns-refunds">returns</Link> policies.</p>
        </div>
      </div>
    </section>
  );
}
