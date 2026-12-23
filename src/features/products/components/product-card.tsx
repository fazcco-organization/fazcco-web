import Link from "next/link";
import Icon from "@/components/ui/icon";
import Price from "@/components/ui/price";
import { defaultVariant, type Product } from "../types";
import AddToBagButton from "./add-to-bag-button";
import ProductVisual from "./product-visual";

export default function ProductCard({ product, priority }: { product: Product; priority?: boolean }) {
  const variant = defaultVariant(product);
  const href = `/products/${product.slug}`;
  return (
    <article className="group flex min-w-0 flex-col">
      <Link href={href} className="relative block overflow-hidden bg-[#e8d9c6]" aria-label={product.name}>
        <div className="motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.04]">
          <ProductVisual name={product.name} slug={product.slug} packStyle={product.packStyle} tint={product.tint} image={product.images[0]} priority={priority} />
        </div>
        <span className="absolute left-3 top-3 bg-paper px-2.5 py-1 text-xs font-semibold uppercase tracking-widest">{product.step}</span>
        <span className="absolute bottom-3 right-3 grid size-11 place-items-center rounded-full bg-paper" aria-hidden="true"><Icon name="diagonal" /></span>
      </Link>
      <div className="flex flex-1 flex-col pt-4">
        <Link href={href} className="min-h-11 font-display text-xl leading-tight hover:underline">{product.name}</Link>
        <div className="my-2 flex flex-wrap justify-between gap-x-2 text-sm">
          <span>{variant.label}</span>
          <Price pricePaise={variant.pricePaise} salePricePaise={variant.salePricePaise} className="font-semibold" />
        </div>
        <AddToBagButton product={product} className="mt-auto w-full px-2" />
      </div>
    </article>
  );
}
