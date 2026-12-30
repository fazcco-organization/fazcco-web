import Image from "next/image";
import Icon from "@/components/ui/icon";
import ProductVisual from "@/features/products/components/product-visual";
import type { OrderPreviewItemDto } from "../order-preview";

type Props = {
  item?: OrderPreviewItemDto | null;
  size?: "sm" | "md";
  className?: string;
};

const sizeMap = {
  sm: "size-11",
  md: "size-16 sm:size-20",
} as const;

/**
 * Fixed-dimension order thumbnail showing the exact ordered product image
 * (or packaging illustration fallback / neutral package icon when unavailable).
 */
export default function OrderItemThumbnail({ item, size = "md", className = "" }: Props) {
  const boxClass = `${sizeMap[size]} shrink-0 overflow-hidden border border-ink/15 bg-[#e8d9c6] ${className}`;

  if (item?.image) {
    return (
      <div className={boxClass}>
        <Image
          src={item.image.url}
          alt={item.image.alt || item.productName}
          width={size === "sm" ? 44 : 80}
          height={size === "sm" ? 44 : 80}
          className="size-full object-cover"
        />
      </div>
    );
  }

  if (item) {
    return (
      <div className={`${boxClass} flex items-center justify-center`}>
        <div className="w-full scale-110">
          <ProductVisual
            name={item.productName}
            slug={item.productSlug}
            packStyle={item.packStyle}
            tint={item.tint}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`${boxClass} flex items-center justify-center bg-linen/80 text-olive/70`} aria-hidden="true">
      <Icon name="package" className={size === "sm" ? "size-4" : "size-6"} />
    </div>
  );
}
