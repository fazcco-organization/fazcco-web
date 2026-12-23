import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/mysql2/migrator";
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addCartItem, getAuthoritativeCart, mergeGuestCartIntoCustomerCart, setCartItemQuantity } from "@/features/cart/service";
import { releaseExpiredReservations } from "@/features/inventory/service";
import { createPendingOrder, getCustomerOrderByNumber, listCustomerOrders, trackGuestOrder } from "@/features/orders/service";
import { getActiveProductBySlugRepo, listActiveCategoriesRepo, listActiveProductsRepo } from "@/features/products/repository";
import { getAdminFromSessionToken, loginAdmin, revokeAdminSession } from "@/lib/auth/admin-auth";
import {
  getCustomerFromSessionToken,
  loginCustomer,
  registerCustomer,
  requestPasswordReset,
  resetPasswordWithToken,
  revokeCustomerSession,
} from "@/lib/auth/customer-auth";
import { hashPassword } from "@/lib/auth/password";
import { assertAdminPermission } from "@/lib/auth/permissions";
import { generateOpaqueToken } from "@/lib/auth/tokens";
import { createDbFromUrl, type FazccoDb } from "@/lib/db";
import { assertSafeTestDatabaseUrl } from "@/lib/db/config";
import {
  adminUsers,
  categories,
  coupons,
  customerSessions,
  inventory,
  inventoryReservations,
  mediaAssets,
  orders,
  productCategories,
  productImages,
  products,
  productVariants,
  rolePermissions,
  roles,
  shippingRules,
} from "@/lib/db/schema";
import { AuthenticationError, AuthorizationError, InsufficientStockError, NotFoundError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

const TABLES_TO_CLEAN = [
  "payment_events",
  "payments",
  "order_status_history",
  "order_addresses",
  "order_items",
  "coupon_usage",
  "inventory_reservations",
  "inventory_movements",
  "orders",
  "cart_items",
  "carts",
  "coupons",
  "shipping_rules",
  "inventory",
  "product_images",
  "product_variants",
  "product_categories",
  "products",
  "categories",
  "media_deletion_queue",
  "media_assets",
  "email_verifications",
  "password_resets",
  "customer_sessions",
  "admin_sessions",
  "addresses",
  "audit_logs",
  "notifications",
  "site_settings",
  "rate_limits",
  "admin_users",
  "role_permissions",
  "roles",
  "users",
];

let db: FazccoDb;
let pool: Pool;

async function resetDisposableTestData() {
  await db.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
  for (const table of TABLES_TO_CLEAN) {
    await db.execute(sql.raw(`DELETE FROM \`${table}\``));
  }
  await db.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
}

describe("Phase 2 MySQL/Drizzle integration suite (disposable local test DB)", () => {
  beforeAll(async () => {
    const rawUrl = process.env.TEST_DATABASE_URL;
    assertSafeTestDatabaseUrl(rawUrl);
    const created = createDbFromUrl(rawUrl!, { ssl: "false", poolSize: 10 });
    db = created.db;
    pool = created.pool;
    const migrationsFolder = path.resolve(import.meta.dirname, "../../../drizzle");
    await migrate(db, { migrationsFolder });
    await resetDisposableTestData();
  }, 30_000);

  afterAll(async () => {
    if (pool) await pool.end();
  });

  it("handles customer registration, login, session expiry/revocation, and password reset", async () => {
    const reg = await registerCustomer({ name: "Asha Nair", email: "asha@example.test", password: "Password#1234" }, { ip: "127.0.0.1" }, db);
    expect(reg.customer.email).toBe("asha@example.test");

    const active = await getCustomerFromSessionToken(reg.session.rawToken, db);
    expect(active?.id).toBe(reg.customer.id);

    // Wrong password and unknown email produce the exact same generic error
    await expect(loginCustomer({ email: "asha@example.test", password: "WrongPassword1" }, { ip: "127.0.0.1" }, db)).rejects.toThrow(
      new AuthenticationError("Invalid email or password."),
    );
    await expect(loginCustomer({ email: "missing@example.test", password: "WrongPassword1" }, { ip: "127.0.0.1" }, db)).rejects.toThrow(
      new AuthenticationError("Invalid email or password."),
    );

    // Revoking session immediately invalidates it
    await revokeCustomerSession(reg.session.rawToken, db);
    expect(await getCustomerFromSessionToken(reg.session.rawToken, db)).toBeNull();

    // New login + expired session check
    const login = await loginCustomer({ email: "asha@example.test", password: "Password#1234" }, { ip: "127.0.0.1" }, db);
    expect(await getCustomerFromSessionToken(login.session.rawToken, db)).not.toBeNull();

    // Password reset updates password and revokes ALL existing sessions
    const reset = await requestPasswordReset("asha@example.test", { ip: "127.0.0.1" }, db);
    expect(reset.resetToken).toBeTruthy();
    await resetPasswordWithToken(reset.resetToken!, "NewStrongPass#5678", db);
    expect(await getCustomerFromSessionToken(login.session.rawToken, db)).toBeNull();

    // Expired session row is rejected
    const login2 = await loginCustomer({ email: "asha@example.test", password: "NewStrongPass#5678" }, { ip: "127.0.0.1" }, db);
    await db
      .update(customerSessions)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(customerSessions.userId, reg.customer.id));
    expect(await getCustomerFromSessionToken(login2.session.rawToken, db)).toBeNull();
  });

  it("keeps admin auth separate from customer auth and enforces RBAC permissions", async () => {
    const [roleRow] = await db.insert(roles).values({ slug: "order_fulfillment", name: "Order Fulfillment" }).$returningId();
    await db.insert(rolePermissions).values([
      { roleId: roleRow!.id, permission: "orders:read" },
      { roleId: roleRow!.id, permission: "orders:write" },
    ]);

    const adminHash = await hashPassword("AdminSecret#9999");
    await db.insert(adminUsers).values({
      publicId: ulid(),
      email: "ops@fazcco.test",
      name: "Ops User",
      passwordHash: adminHash,
      roleId: roleRow!.id,
    });

    const { admin, session } = await loginAdmin({ email: "ops@fazcco.test", password: "AdminSecret#9999" }, { ip: "127.0.0.1" }, db);
    expect(admin.roleSlug).toBe("order_fulfillment");
    expect(() => assertAdminPermission(admin, "orders:write")).not.toThrow();
    expect(() => assertAdminPermission(admin, "products:write")).toThrow(AuthorizationError);

    // Admin token cannot be used as customer session
    expect(await getCustomerFromSessionToken(session.rawToken, db)).toBeNull();
    expect(await getAdminFromSessionToken(session.rawToken, db)).not.toBeNull();

    await revokeAdminSession(session.rawToken, db);
    expect(await getAdminFromSessionToken(session.rawToken, db)).toBeNull();
  });

  it("serves active catalog with ordered images, variants, stock, category filter, search, and pagination", async () => {
    const [catDaily] = await db.insert(categories).values({ publicId: ulid(), slug: "daily-essentials", name: "Daily essentials", sortOrder: 1 }).$returningId();
    const [catTreat] = await db.insert(categories).values({ publicId: ulid(), slug: "treatments", name: "Treatments", sortOrder: 2 }).$returningId();

    const [pActive] = await db
      .insert(products)
      .values({
        publicId: ulid(),
        slug: "face-wash",
        name: "Face Wash",
        stepLabel: "Cleanse",
        description: "Gentle cleanser for daily use.",
        status: "active",
        isFeatured: true,
        packStyle: "pump",
        tint: "#ddd5c3",
      })
      .$returningId();

    const [pDraft] = await db
      .insert(products)
      .values({
        publicId: ulid(),
        slug: "draft-serum",
        name: "Draft Serum",
        stepLabel: "Treat",
        description: "Not published yet.",
        status: "draft",
      })
      .$returningId();

    await db.insert(productCategories).values([
      { productId: pActive!.id, categoryId: catDaily!.id, isPrimary: true },
      { productId: pDraft!.id, categoryId: catTreat!.id, isPrimary: true },
    ]);

    const [v1] = await db
      .insert(productVariants)
      .values({ publicId: ulid(), productId: pActive!.id, sku: "FW-100", label: "100 ml", pricePaise: 44900, sortOrder: 1 })
      .$returningId();
    const [v2] = await db
      .insert(productVariants)
      .values({ publicId: ulid(), productId: pActive!.id, sku: "FW-200", label: "200 ml", pricePaise: 79900, salePricePaise: 69900, sortOrder: 2 })
      .$returningId();

    await db.insert(inventory).values([
      { variantId: v1!.id, onHand: 10, reserved: 0 },
      { variantId: v2!.id, onHand: 0, reserved: 0 },
    ]);

    const [a1] = await db
      .insert(mediaAssets)
      .values({ publicId: ulid(), providerPublicId: "fazcco/fw-2", secureUrl: "https://res.cloudinary.com/demo/fw-2.webp", width: 800, height: 800 })
      .$returningId();
    const [a2] = await db
      .insert(mediaAssets)
      .values({ publicId: ulid(), providerPublicId: "fazcco/fw-1", secureUrl: "https://res.cloudinary.com/demo/fw-1.webp", width: 800, height: 800 })
      .$returningId();

    await db.insert(productImages).values([
      { productId: pActive!.id, assetId: a1!.id, sortOrder: 2, altText: "Second" },
      { productId: pActive!.id, assetId: a2!.id, sortOrder: 1, altText: "First" },
    ]);

    const cats = await listActiveCategoriesRepo(db);
    expect(cats.map((c) => c.slug)).toEqual(["daily-essentials", "treatments"]);

    const listed = await listActiveProductsRepo({ categorySlug: "daily-essentials", query: "Wash", page: 1, pageSize: 12 }, db);
    expect(listed.total).toBe(1);
    expect(listed.items[0]?.slug).toBe("face-wash");
    expect(listed.items[0]?.images.map((i) => i.alt)).toEqual(["First", "Second"]);
    expect(listed.items[0]?.variants.map((v) => ({ sku: v.sku, inStock: v.inStock }))).toEqual([
      { sku: "FW-100", inStock: true },
      { sku: "FW-200", inStock: false },
    ]);

    // Draft product is invisible on storefront
    expect(await getActiveProductBySlugRepo("draft-serum", db)).toBeNull();
  });

  it("handles server-authoritative carts, guest-to-customer merge, orders, snapshots, idempotency, ownership, tracking, concurrency, and expiry", async () => {
    const owner1 = await registerCustomer({ name: "Buyer One", email: "buyer1@example.test", password: "Password#1234" }, { ip: "127.0.0.1" }, db);
    const owner2 = await registerCustomer({ name: "Buyer Two", email: "buyer2@example.test", password: "Password#1234" }, { ip: "127.0.0.1" }, db);

    const [pRow] = await db
      .insert(products)
      .values({
        publicId: ulid(),
        slug: "rice-water-toner",
        name: "Rice Water Toner",
        stepLabel: "Tone",
        description: "Refreshing rice water toner.",
        status: "active",
      })
      .$returningId();

    const variantPubId = ulid();
    const [vRow] = await db
      .insert(productVariants)
      .values({ publicId: variantPubId, productId: pRow!.id, sku: "RWT-100", label: "100 ml", pricePaise: 50000 })
      .$returningId();
    await db.insert(inventory).values({ variantId: vRow!.id, onHand: 5, reserved: 0 });

    await db.insert(shippingRules).values({
      publicId: ulid(),
      stateCode: "KL",
      stateName: "Kerala",
      chargePaise: 6000,
      freeOverPaise: 120000,
      isActive: true,
    });

    await db.insert(coupons).values({
      publicId: ulid(),
      code: "WELCOME10",
      discountType: "percentage",
      discountValue: 10,
      minOrderPaise: 50000,
      usageLimit: 5,
      perUserLimit: 1,
      isActive: true,
    });

    // Guest cart + merge into customer cart
    const guestToken = generateOpaqueToken(24);
    await addCartItem({ guestToken }, { variantPublicId: variantPubId, quantity: 2 }, db);
    await mergeGuestCartIntoCustomerCart(guestToken, owner1.customer.id, db);
    const merged = await getAuthoritativeCart({ userId: owner1.customer.id }, db);
    expect(merged.subtotalPaise).toBe(100000);
    expect(merged.itemCount).toBe(2);

    // Quantity limit against available stock
    await expect(setCartItemQuantity({ userId: owner1.customer.id }, { variantPublicId: variantPubId, quantity: 9 }, db)).rejects.toThrow(InsufficientStockError);

    const addr = {
      fullName: "Buyer One",
      phone: "9876543210",
      email: "buyer1@example.test",
      line1: "12 MG Road",
      city: "Kochi",
      district: "Ernakulam",
      stateCode: "KL",
      pincode: "682011",
    };

    // Idempotent order creation (subtotal 100000 - 10% coupon 10000 + shipping 6000 = 96000)
    const created = await createPendingOrder(
      {
        items: [{ variantId: variantPubId, quantity: 2 }],
        shippingAddress: addr,
        couponCode: "WELCOME10",
        idempotencyKey: "checkout-key-0001",
        userId: owner1.customer.id,
        cartOwner: { userId: owner1.customer.id },
      },
      db,
    );

    expect(created.idempotentReplay).toBe(false);
    expect(created.trackingToken).toBeTruthy();
    expect(created.order.status).toBe("pending_payment");
    expect(created.order.paymentStatus).toBe("pending");
    expect(created.order.subtotalPaise).toBe(100000);
    expect(created.order.discountPaise).toBe(10000);
    expect(created.order.shippingPaise).toBe(6000);
    expect(created.order.totalPaise).toBe(96000);

    // Replaying same idempotencyKey returns same order without double-reserving stock
    const replay = await createPendingOrder(
      {
        items: [{ variantId: variantPubId, quantity: 2 }],
        shippingAddress: addr,
        couponCode: "WELCOME10",
        idempotencyKey: "checkout-key-0001",
        userId: owner1.customer.id,
      },
      db,
    );
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.order.orderNumber).toBe(created.order.orderNumber);

    // Cart was cleared on order creation
    expect((await getAuthoritativeCart({ userId: owner1.customer.id }, db)).itemCount).toBe(0);

    // Mutating product name/price later does NOT change immutable order snapshots
    await db.update(products).set({ name: "Renamed Toner" }).where(eq(products.id, pRow!.id));
    await db.update(productVariants).set({ pricePaise: 99900 }).where(eq(productVariants.id, vRow!.id));

    const ownerOrder = await getCustomerOrderByNumber(owner1.customer.id, created.order.orderNumber, db);
    expect(ownerOrder.items[0]?.productName).toBe("Rice Water Toner");
    expect(ownerOrder.items[0]?.unitPricePaise).toBe(50000);
    expect((await listCustomerOrders(owner1.customer.id, db)).length).toBe(1);

    // Another customer cannot read owner1's order
    await expect(getCustomerOrderByNumber(owner2.customer.id, created.order.orderNumber, db)).rejects.toThrow(NotFoundError);

    // Guest tracking via unpredictable trackingToken masks street address
    const tracked = await trackGuestOrder({ trackingToken: created.trackingToken!, ip: "127.0.0.1" }, db);
    expect(tracked.orderNumber).toBe(created.order.orderNumber);
    expect(tracked.destination).toEqual({ city: "Kochi", stateName: "Kerala" });

    // Concurrency protection: remaining available stock is 5 - 2 = 3. Fire 6 parallel orders for qty 1 each.
    const concurrentResults = await Promise.allSettled(
      Array.from({ length: 6 }, (_, idx) =>
        createPendingOrder(
          {
            items: [{ variantId: variantPubId, quantity: 1 }],
            shippingAddress: { ...addr, email: `race${idx}@example.test` },
            idempotencyKey: `race-key-${idx}`,
          },
          db,
        ),
      ),
    );

    const fulfilled = concurrentResults.filter((r) => r.status === "fulfilled");
    const rejected = concurrentResults.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(3);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(InsufficientStockError);
    }

    const [invAfterRace] = await db.select().from(inventory).where(eq(inventory.variantId, vRow!.id));
    expect(invAfterRace?.onHand).toBe(5);
    expect(invAfterRace?.reserved).toBe(5);

    // Reservation expiry releases stock and cancels unpaid pending orders
    await db.update(inventoryReservations).set({ expiresAt: new Date(Date.now() - 60_000) });
    const released = await releaseExpiredReservations(db);
    expect(released.ordersCancelled).toBe(4);
    expect(released.reservationsReleased).toBe(4);

    const [invAfterExpiry] = await db.select().from(inventory).where(eq(inventory.variantId, vRow!.id));
    expect(invAfterExpiry?.reserved).toBe(0);
    const [orderAfterExpiry] = await db.select().from(orders).where(eq(orders.orderNumber, created.order.orderNumber));
    expect(orderAfterExpiry?.status).toBe("cancelled");
  });
});
