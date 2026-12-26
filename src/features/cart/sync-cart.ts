"use client";

import type { BagLine } from "./bag-context";

type ServerCartItem = {
  variantId: string;
  productSlug: string;
  name: string;
  variantLabel: string;
  unitPricePaise: number;
  packStyle: string;
  tint: string;
  imageUrl: string | null;
  quantity: number;
};

type BagSyncTarget = {
  lines: BagLine[];
  add: (line: Omit<BagLine, "quantity">, quantity?: number) => void;
};

/**
 * Synchronizes guest LocalStorage bag items with the authenticated customer's
 * server-side cart without duplicating existing variants or losing LocalStorage items.
 */
export async function syncBagWithServerCart(
  bag: BagSyncTarget,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  try {
    const res = await fetchImpl("/api/cart", { cache: "no-store" });
    if (!res.ok) return;

    const data = await res.json();
    const serverItems: ServerCartItem[] = Array.isArray(data?.cart?.items) ? data.cart.items : [];
    const serverByVariant = new Map(serverItems.map((item) => [item.variantId, item]));

    for (const line of bag.lines) {
      const serverItem = serverByVariant.get(line.variantId);
      try {
        if (!serverItem) {
          await fetchImpl("/api/cart/items", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ variantId: line.variantId, quantity: line.quantity }),
          });
        } else if (serverItem.quantity !== line.quantity) {
          await fetchImpl(`/api/cart/items/${encodeURIComponent(line.variantId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: line.quantity }),
          });
        }
      } catch {
        /* Preserve LocalStorage item even if server sync for one variant fails */
      }
    }

    const localIds = new Set(bag.lines.map((l) => l.variantId));
    for (const item of serverItems) {
      if (!localIds.has(item.variantId)) {
        localIds.add(item.variantId);
        bag.add(
          {
            variantId: item.variantId,
            productSlug: item.productSlug,
            name: item.name,
            variantLabel: item.variantLabel,
            displayPricePaise: item.unitPricePaise,
            packStyle: item.packStyle,
            tint: item.tint,
            imageUrl: item.imageUrl ?? undefined,
          },
          item.quantity,
        );
      }
    }
  } catch {
    /* Preserve existing LocalStorage bag even if server cart sync is unavailable */
  }
}
