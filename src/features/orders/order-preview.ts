import { asc, eq, inArray } from "drizzle-orm";
import type { PackStyle } from "@/features/products/types";
import type { FazccoDb } from "@/lib/db";
import { mediaAssets, orderItems, productImages, products } from "@/lib/db/schema";

const VALID_PACK_STYLES = new Set<PackStyle>(["box", "creamBox", "sachet", "jar", "pump", "dropper"]);

function toPackStyle(raw: string | null | undefined): PackStyle {
  return raw && VALID_PACK_STYLES.has(raw as PackStyle) ? (raw as PackStyle) : "jar";
}

export type OrderPreviewItemDto = {
  productSlug: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  packStyle: PackStyle;
  tint: string;
  image: {
    url: string;
    alt: string;
    width: number;
    height: number;
  } | null;
};

export type OrderPreviewSummary = {
  previewItem: OrderPreviewItemDto | null;
  lineCount: number;
  totalQuantity: number;
};

/**
 * Loads representative first-item snapshots, item counts, and product thumbnails
 * for a batch of order IDs in two bounded queries.
 */
export async function loadOrderItemPreviews(
  orderIds: number[],
  db: FazccoDb,
): Promise<Map<number, OrderPreviewSummary>> {
  const result = new Map<number, OrderPreviewSummary>();
  if (orderIds.length === 0) return result;

  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      productId: orderItems.productId,
      productSlug: orderItems.productSlugSnapshot,
      productName: orderItems.productNameSnapshot,
      variantLabel: orderItems.variantLabelSnapshot,
      quantity: orderItems.quantity,
      packStyle: products.packStyle,
      tint: products.tint,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .where(inArray(orderItems.orderId, orderIds))
    .orderBy(asc(orderItems.id));

  const firstByOrder = new Map<
    number,
    {
      productId: number | null;
      productSlug: string;
      productName: string;
      variantLabel: string;
      quantity: number;
      packStyle: PackStyle;
      tint: string;
    }
  >();

  for (const row of itemRows) {
    const existing = result.get(row.orderId) ?? {
      previewItem: null,
      lineCount: 0,
      totalQuantity: 0,
    };
    existing.lineCount += 1;
    existing.totalQuantity += row.quantity;
    result.set(row.orderId, existing);

    if (!firstByOrder.has(row.orderId)) {
      firstByOrder.set(row.orderId, {
        productId: row.productId,
        productSlug: row.productSlug,
        productName: row.productName,
        variantLabel: row.variantLabel,
        quantity: row.quantity,
        packStyle: toPackStyle(row.packStyle),
        tint: row.tint ?? "#e5d6bb",
      });
    }
  }

  const productIds = Array.from(
    new Set(
      Array.from(firstByOrder.values())
        .map((item) => item.productId)
        .filter((id): id is number => typeof id === "number" && id > 0),
    ),
  );

  const imageByProduct = new Map<number, { url: string; alt: string; width: number; height: number }>();
  if (productIds.length > 0) {
    const imgRows = await db
      .select({
        productId: productImages.productId,
        url: mediaAssets.secureUrl,
        alt: productImages.altText,
        assetAlt: mediaAssets.altText,
        width: mediaAssets.width,
        height: mediaAssets.height,
      })
      .from(productImages)
      .innerJoin(mediaAssets, eq(productImages.assetId, mediaAssets.id))
      .where(inArray(productImages.productId, productIds))
      .orderBy(asc(productImages.sortOrder), asc(productImages.id));

    for (const img of imgRows) {
      if (!imageByProduct.has(img.productId)) {
        imageByProduct.set(img.productId, {
          url: img.url,
          alt: img.alt ?? img.assetAlt ?? "",
          width: img.width ?? 800,
          height: img.height ?? 725,
        });
      }
    }
  }

  for (const [orderId, first] of firstByOrder.entries()) {
    const summary = result.get(orderId);
    if (!summary) continue;
    const img = first.productId ? (imageByProduct.get(first.productId) ?? null) : null;
    summary.previewItem = {
      productSlug: first.productSlug,
      productName: first.productName,
      variantLabel: first.variantLabel,
      quantity: first.quantity,
      packStyle: first.packStyle,
      tint: first.tint,
      image: img
        ? {
            ...img,
            alt: img.alt || first.productName,
          }
        : null,
    };
  }

  return result;
}
