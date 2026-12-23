"use client";

import Image from "next/image";
import { useState } from "react";
import type { PackStyle, ProductImage } from "../types";
import ProductVisual from "./product-visual";

type Props = {
  name: string;
  slug: string;
  packStyle: PackStyle;
  tint: string;
  images: ProductImage[];
};

/** Product detail gallery: shows Cloudinary images with thumbnails when available, or ProductVisual fallback. */
export default function ProductGallery({ name, slug, packStyle, tint, images }: Props) {
  const [index, setIndex] = useState(0);
  const current = images[index] ?? images[0];

  return (
    <div>
      <div className="overflow-hidden">
        <ProductVisual name={name} slug={slug} packStyle={packStyle} tint={tint} image={current} priority sizes="(min-width:768px) 50vw, 100vw" />
      </div>
      {images.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="region" aria-label={`${name} images`}>
          {images.map((img, i) => (
            <button
              key={img.url}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`View image ${i + 1} of ${images.length}`}
              aria-pressed={i === index}
              className={`relative size-16 shrink-0 overflow-hidden border bg-[#e8d9c6] ${i === index ? "border-olive ring-1 ring-olive" : "border-ink/20 opacity-80 hover:opacity-100"}`}
            >
              <Image src={img.url} alt="" fill sizes="64px" className="object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
