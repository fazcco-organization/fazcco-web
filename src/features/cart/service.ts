import { and, asc, eq, sql } from "drizzle-orm";
import { MAX_LINE_QUANTITY } from "@/config/site";
import { validateCouponForCheckout, type EvaluatedCoupon } from "@/features/coupons/service";
import { releaseExpiredReservations } from "@/features/inventory/service";
import { getAuthoritativeVariantsByPublicIds, type AuthoritativeVariant } from "@/features/products/repository";
import { calculateShipping, type ShippingQuote } from "@/features/shipping/service";
import { sha256Hex } from "@/lib/auth/tokens";
import { getDb, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import { cartItems, carts, siteSettings } from "@/lib/db/schema";
import { InsufficientStockError, NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type CartOwner = { userId: number; guestToken?: never } | { userId?: never; guestToken: string };

export type TaxConfig = {
  /** "inclusive": product prices already include GST (taxPaise added = 0). "exclusive": adds rateBps on discounted subtotal. */
  mode: "inclusive" | "exclusive";
  /** Basis points (e.g. 1800 = 18%). Defaults to 0 until store owner finalizes GST rules. */
  rateBps: number;
};

export const DEFAULT_TAX_CONFIG: TaxConfig = { mode: "inclusive", rateBps: 0 };

export type AuthoritativeCartLine = {
  variantId: string;
  internalVariantId: number;
  productId: number;
  productSlug: string;
  name: string;
  variantLabel: string;
  sku: string;
  packStyle: string;
  tint: string;
  imageUrl: string | null;
  unitPricePaise: number;
  compareAtPricePaise: number | null;
  quantity: number;
  lineTotalPaise: number;
  availableStock: number;
  inStock: boolean;
};

export type AuthoritativeCart = {
  cartPublicId: string | null;
  items: AuthoritativeCartLine[];
  itemCount: number;
  subtotalPaise: number;
  couponCode: string | null;
  hasStockIssue: boolean;
};

export type PricingBreakdown = {
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  taxConfig: TaxConfig;
};

/** Pure authoritative money calculation in integer paise. */
export function computeOrderTotals(params: {
  lines: { unitPricePaise: number; quantity: number }[];
  discountPaise?: number;
  shippingPaise?: number;
  taxConfig?: TaxConfig;
}): PricingBreakdown {
  const subtotalPaise = params.lines.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0);
  const discountPaise = Math.max(0, Math.min(subtotalPaise, Math.floor(params.discountPaise ?? 0)));
  const discountedSubtotal = subtotalPaise - discountPaise;
  const shippingPaise = Math.max(0, Math.floor(params.shippingPaise ?? 0));
  const taxConfig = params.taxConfig ?? DEFAULT_TAX_CONFIG;

  const taxPaise =
    taxConfig.mode === "exclusive" && taxConfig.rateBps > 0
      ? Math.round((discountedSubtotal * taxConfig.rateBps) / 10_000)
      : 0;

  const totalPaise = discountedSubtotal + shippingPaise + taxPaise;
  return { subtotalPaise, discountPaise, shippingPaise, taxPaise, totalPaise, taxConfig };
}

export async function getTaxConfig(db: DbExecutor = getDb()): Promise<TaxConfig> {
  const rows = await db.select().from(siteSettings).where(eq(siteSettings.key, "tax_config")).limit(1);
  const row = rows[0];
  if (!row) return DEFAULT_TAX_CONFIG;
  try {
    const parsed = JSON.parse(row.valueJson) as Partial<TaxConfig>;
    const mode = parsed.mode === "exclusive" ? "exclusive" : "inclusive";
    const rateBps = typeof parsed.rateBps === "number" && Number.isFinite(parsed.rateBps) ? Math.max(0, Math.min(5000, Math.floor(parsed.rateBps))) : 0;
    return { mode, rateBps };
  } catch {
    return DEFAULT_TAX_CONFIG;
  }
}

async function findCartRow(owner: CartOwner, db: DbExecutor) {
  if (owner.userId !== undefined) {
    const rows = await db.select().from(carts).where(eq(carts.userId, owner.userId)).limit(1);
    return rows[0] ?? null;
  }
  const hash = sha256Hex(owner.guestToken);
  const rows = await db.select().from(carts).where(eq(carts.guestTokenHash, hash)).limit(1);
  return rows[0] ?? null;
}

async function findOrCreateCartRow(owner: CartOwner, db: DbExecutor) {
  const existing = await findCartRow(owner, db);
  if (existing) return existing;

  const publicId = ulid();
  const expiresAt = owner.userId !== undefined ? null : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const inserted = await db
    .insert(carts)
    .values({
      publicId,
      userId: owner.userId ?? null,
      guestTokenHash: owner.guestToken ? sha256Hex(owner.guestToken) : null,
      expiresAt,
    })
    .$returningId();

  const id = inserted[0]!.id;
  const rows = await db.select().from(carts).where(eq(carts.id, id)).limit(1);
  return rows[0]!;
}

export function buildAuthoritativeLines(
  requested: { variantPublicId: string; quantity: number }[],
  variantMap: Map<string, AuthoritativeVariant>,
): AuthoritativeCartLine[] {
  const lines: AuthoritativeCartLine[] = [];
  for (const req of requested) {
    const v = variantMap.get(req.variantPublicId);
    if (!v || !v.isActive || v.productStatus !== "active") continue;
    const qty = Math.max(1, Math.min(MAX_LINE_QUANTITY, Math.floor(req.quantity)));
    lines.push({
      variantId: v.publicId,
      internalVariantId: v.id,
      productId: v.productId,
      productSlug: v.productSlug,
      name: v.productName,
      variantLabel: v.label,
      sku: v.sku,
      packStyle: v.packStyle,
      tint: v.tint,
      imageUrl: v.imageUrl,
      unitPricePaise: v.effectivePricePaise,
      compareAtPricePaise: v.salePricePaise !== null && v.salePricePaise < v.pricePaise ? v.pricePaise : null,
      quantity: qty,
      lineTotalPaise: v.effectivePricePaise * qty,
      availableStock: v.availableStock,
      inStock: v.availableStock >= qty,
    });
  }
  return lines;
}

export async function getAuthoritativeCart(owner: CartOwner, db: DbExecutor = getDb()): Promise<AuthoritativeCart> {
  const cartRow = await findCartRow(owner, db);
  if (!cartRow) {
    return { cartPublicId: null, items: [], itemCount: 0, subtotalPaise: 0, couponCode: null, hasStockIssue: false };
  }

  const rows = await db
    .select({
      quantity: cartItems.quantity,
      variantPublicId: sql<string>`(SELECT pv.public_id FROM product_variants pv WHERE pv.id = ${cartItems.variantId})`,
    })
    .from(cartItems)
    .where(eq(cartItems.cartId, cartRow.id))
    .orderBy(asc(cartItems.id));

  const validRequests = rows.filter((r) => Boolean(r.variantPublicId));
  const variantMap = await getAuthoritativeVariantsByPublicIds(validRequests.map((r) => r.variantPublicId), db);
  const items = buildAuthoritativeLines(validRequests, variantMap);
  const subtotalPaise = items.reduce((sum, l) => sum + l.lineTotalPaise, 0);
  const itemCount = items.reduce((sum, l) => sum + l.quantity, 0);

  return {
    cartPublicId: cartRow.publicId,
    items,
    itemCount,
    subtotalPaise,
    couponCode: cartRow.couponCode,
    hasStockIssue: items.some((l) => !l.inStock),
  };
}

export async function addCartItem(
  owner: CartOwner,
  input: { variantPublicId: string; quantity: number },
  db: FazccoDb = getDb(),
): Promise<AuthoritativeCart> {
  const qtyToAdd = Math.floor(input.quantity);
  if (!Number.isInteger(qtyToAdd) || qtyToAdd < 1 || qtyToAdd > MAX_LINE_QUANTITY) {
    throw new ValidationError(`Quantity must be between 1 and ${MAX_LINE_QUANTITY}.`);
  }

  const variantMap = await getAuthoritativeVariantsByPublicIds([input.variantPublicId], db);
  const variant = variantMap.get(input.variantPublicId);
  if (!variant || !variant.isActive || variant.productStatus !== "active") {
    throw new NotFoundError("This product option is no longer available.");
  }

  await withTransaction(async (tx) => {
    const cartRow = await findOrCreateCartRow(owner, tx);
    const existingRows = await tx
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.variantId, variant.id)))
      .limit(1);

    const existing = existingRows[0];
    const nextQty = (existing?.quantity ?? 0) + qtyToAdd;

    if (nextQty > MAX_LINE_QUANTITY) {
      throw new ValidationError(`You can add at most ${MAX_LINE_QUANTITY} units of one item.`);
    }
    if (nextQty > variant.availableStock) {
      throw new InsufficientStockError(
        variant.availableStock > 0
          ? `Only ${variant.availableStock} left in stock for "${variant.productName}".`
          : `"${variant.productName}" is currently out of stock.`,
        { variantId: variant.id, available: variant.availableStock },
      );
    }

    if (existing) {
      await tx.update(cartItems).set({ quantity: nextQty, updatedAt: new Date() }).where(eq(cartItems.id, existing.id));
    } else {
      await tx.insert(cartItems).values({ cartId: cartRow.id, variantId: variant.id, quantity: nextQty });
    }
  }, db);

  return getAuthoritativeCart(owner, db);
}

export async function setCartItemQuantity(
  owner: CartOwner,
  input: { variantPublicId: string; quantity: number },
  db: FazccoDb = getDb(),
): Promise<AuthoritativeCart> {
  const qty = Math.floor(input.quantity);
  if (!Number.isInteger(qty) || qty < 0 || qty > MAX_LINE_QUANTITY) {
    throw new ValidationError(`Quantity must be between 0 and ${MAX_LINE_QUANTITY}.`);
  }

  const variantMap = await getAuthoritativeVariantsByPublicIds([input.variantPublicId], db);
  const variant = variantMap.get(input.variantPublicId);
  if (!variant) {
    throw new NotFoundError("Product variant not found.");
  }

  if (qty > 0) {
    if (!variant.isActive || variant.productStatus !== "active") {
      throw new NotFoundError("This product option is no longer available.");
    }
    if (qty > variant.availableStock) {
      throw new InsufficientStockError(
        variant.availableStock > 0
          ? `Only ${variant.availableStock} left in stock for "${variant.productName}".`
          : `"${variant.productName}" is currently out of stock.`,
        { variantId: variant.id, available: variant.availableStock },
      );
    }
  }

  await withTransaction(async (tx) => {
    const cartRow = await findCartRow(owner, tx);
    if (!cartRow) return;
    if (qty === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.variantId, variant.id)));
    } else {
      const existing = await tx
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.variantId, variant.id)))
        .limit(1);
      if (existing[0]) {
        await tx.update(cartItems).set({ quantity: qty, updatedAt: new Date() }).where(eq(cartItems.id, existing[0].id));
      } else {
        await tx.insert(cartItems).values({ cartId: cartRow.id, variantId: variant.id, quantity: qty });
      }
    }
  }, db);

  return getAuthoritativeCart(owner, db);
}

export async function setCartCoupon(owner: CartOwner, code: string | null, db: FazccoDb = getDb()): Promise<AuthoritativeCart> {
  const cartRow = await findCartRow(owner, db);
  if (!cartRow) {
    return { cartPublicId: null, items: [], itemCount: 0, subtotalPaise: 0, couponCode: null, hasStockIssue: false };
  }

  const normalized = code?.trim().toUpperCase() || null;
  if (normalized) {
    const current = await getAuthoritativeCart(owner, db);
    await validateCouponForCheckout({ code: normalized, subtotalPaise: current.subtotalPaise, userId: owner.userId ?? null }, db);
  }

  await db.update(carts).set({ couponCode: normalized, updatedAt: new Date() }).where(eq(carts.id, cartRow.id));
  return getAuthoritativeCart(owner, db);
}

export async function clearCartInTx(owner: CartOwner, tx: DbExecutor): Promise<void> {
  const cartRow = await findCartRow(owner, tx);
  if (!cartRow) return;
  await tx.delete(cartItems).where(eq(cartItems.cartId, cartRow.id));
  await tx.update(carts).set({ couponCode: null, updatedAt: new Date() }).where(eq(carts.id, cartRow.id));
}

/** Merges a guest DB cart into a customer's DB cart upon sign-in/registration and removes the guest cart. */
export async function mergeGuestCartIntoCustomerCart(guestToken: string, userId: number, db: FazccoDb = getDb()): Promise<void> {
  if (!guestToken.trim()) return;

  await withTransaction(async (tx) => {
    const guestCart = await findCartRow({ guestToken }, tx);
    if (!guestCart) return;

    const guestItems = await tx.select().from(cartItems).where(eq(cartItems.cartId, guestCart.id));
    if (guestItems.length === 0) {
      await tx.delete(carts).where(eq(carts.id, guestCart.id));
      return;
    }

    const userCart = await findOrCreateCartRow({ userId }, tx);
    for (const item of guestItems) {
      const existing = await tx
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.cartId, userCart.id), eq(cartItems.variantId, item.variantId)))
        .limit(1);

      const mergedQty = Math.min(MAX_LINE_QUANTITY, (existing[0]?.quantity ?? 0) + item.quantity);
      if (existing[0]) {
        await tx.update(cartItems).set({ quantity: mergedQty, updatedAt: new Date() }).where(eq(cartItems.id, existing[0].id));
      } else {
        await tx.insert(cartItems).values({ cartId: userCart.id, variantId: item.variantId, quantity: mergedQty });
      }
    }

    if (!userCart.couponCode && guestCart.couponCode) {
      await tx.update(carts).set({ couponCode: guestCart.couponCode, updatedAt: new Date() }).where(eq(carts.id, userCart.id));
    }
    await tx.delete(carts).where(eq(carts.id, guestCart.id));
  }, db);
}

export type CheckoutQuote = {
  items: AuthoritativeCartLine[];
  coupon: EvaluatedCoupon | null;
  shipping: ShippingQuote;
  totals: PricingBreakdown;
};

/** Computes a server-authoritative checkout quote without reserving stock or creating an order. */
export async function computeCheckoutQuote(
  params: {
    items: { variantId: string; quantity: number }[];
    stateCode: string;
    couponCode?: string | null;
    userId?: number | null;
    guestEmail?: string | null;
    allowLazyCleanup?: boolean;
  },
  db: DbExecutor = getDb(),
): Promise<CheckoutQuote> {
  if (params.items.length === 0) {
    throw new ValidationError("Your bag is empty.");
  }

  let variantMap = await getAuthoritativeVariantsByPublicIds(params.items.map((i) => i.variantId), db);
  let lines = buildAuthoritativeLines(
    params.items.map((i) => ({ variantPublicId: i.variantId, quantity: i.quantity })),
    variantMap,
  );

  if (lines.length !== params.items.length) {
    throw new ValidationError("One or more items in your bag are no longer available.");
  }

  if (params.allowLazyCleanup !== false && lines.some((l) => !l.inStock)) {
    const insufficientVariantIds = lines.filter((l) => !l.inStock).map((l) => l.internalVariantId);
    const released = await releaseExpiredReservations(db as FazccoDb, new Date(), {
      variantIds: insufficientVariantIds,
      limit: 20,
    });
    if (released.reservationsReleased > 0) {
      variantMap = await getAuthoritativeVariantsByPublicIds(params.items.map((i) => i.variantId), db);
      lines = buildAuthoritativeLines(
        params.items.map((i) => ({ variantPublicId: i.variantId, quantity: i.quantity })),
        variantMap,
      );
    }
  }

  const stockProblem = lines.find((l) => !l.inStock);
  if (stockProblem) {
    throw new InsufficientStockError(
      stockProblem.availableStock > 0
        ? `Only ${stockProblem.availableStock} left in stock for "${stockProblem.name}".`
        : `"${stockProblem.name}" is currently out of stock.`,
      { variantId: stockProblem.internalVariantId, available: stockProblem.availableStock },
    );
  }

  const rawSubtotal = lines.reduce((s, l) => s + l.lineTotalPaise, 0);
  let coupon: EvaluatedCoupon | null = null;
  if (params.couponCode?.trim()) {
    coupon = await validateCouponForCheckout(
      { code: params.couponCode, subtotalPaise: rawSubtotal, userId: params.userId, guestEmail: params.guestEmail },
      db,
    );
  }

  const discountedSubtotal = rawSubtotal - (coupon?.discountPaise ?? 0);
  const [shipping, taxConfig] = await Promise.all([
    calculateShipping({ stateCode: params.stateCode, subtotalAfterDiscountPaise: discountedSubtotal }, db),
    getTaxConfig(db),
  ]);

  const totals = computeOrderTotals({
    lines,
    discountPaise: coupon?.discountPaise ?? 0,
    shippingPaise: shipping.chargePaise,
    taxConfig,
  });

  return { items: lines, coupon, shipping, totals };
}
