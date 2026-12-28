import { boolean, char, index, int, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { products, productVariants } from "./catalog";
import { createdAt, fkId, paise, pk, publicId, updatedAt, utcDatetime } from "./common";
import { adminUsers, users } from "./identity";

export const carts = mysqlTable(
  "carts",
  {
    id: pk(),
    publicId: publicId(),
    userId: fkId("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    couponCode: varchar("coupon_code", { length: 64 }),
    expiresAt: utcDatetime("expires_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_carts_user_id").on(t.userId),
    uniqueIndex("uq_carts_guest_token_hash").on(t.guestTokenHash),
  ],
);

export const cartItems = mysqlTable(
  "cart_items",
  {
    id: pk(),
    cartId: fkId("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    variantId: fkId("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    quantity: int("quantity", { unsigned: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_cart_items_cart_variant").on(t.cartId, t.variantId)],
);

export const coupons = mysqlTable(
  "coupons",
  {
    id: pk(),
    publicId: publicId(),
    code: varchar("code", { length: 64 }).notNull(),
    description: varchar("description", { length: 255 }),
    discountType: mysqlEnum("discount_type", ["percentage", "fixed"]).notNull(),
    /** Percentage 1..100 when discountType='percentage', or integer paise when discountType='fixed'. */
    discountValue: int("discount_value", { unsigned: true }).notNull(),
    maxDiscountPaise: paise("max_discount_paise"),
    minOrderPaise: paise("min_order_paise").notNull().default(0),
    usageLimit: int("usage_limit", { unsigned: true }),
    perUserLimit: int("per_user_limit", { unsigned: true }),
    usedCount: int("used_count", { unsigned: true }).notNull().default(0),
    startsAt: utcDatetime("starts_at"),
    expiresAt: utcDatetime("expires_at"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_coupons_code").on(t.code), index("idx_coupons_active_dates").on(t.isActive, t.startsAt, t.expiresAt)],
);

export const shippingRules = mysqlTable(
  "shipping_rules",
  {
    id: pk(),
    publicId: publicId(),
    stateCode: char("state_code", { length: 2 }).notNull(),
    stateName: varchar("state_name", { length: 80 }).notNull(),
    chargePaise: paise("charge_paise").notNull(),
    freeOverPaise: paise("free_over_paise"),
    estimatedDaysMin: int("estimated_days_min", { unsigned: true }),
    estimatedDaysMax: int("estimated_days_max", { unsigned: true }),
    isActive: boolean("is_active").notNull().default(true),
    conditionsJson: text("conditions_json"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_shipping_rules_state_code").on(t.stateCode), index("idx_shipping_rules_active").on(t.isActive)],
);

export const ORDER_STATUS_VALUES = [
  "pending_payment",
  "payment_review",
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUS_VALUES)[number];

export const PAYMENT_STATUS_VALUES = ["pending", "authorized", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUS_VALUES)[number];

export const orders = mysqlTable(
  "orders",
  {
    id: pk(),
    publicId: publicId(),
    orderNumber: varchar("order_number", { length: 32 }).notNull(),
    /** SHA-256 hash of the unpredictable guest tracking secret returned once at order creation. */
    trackingTokenHash: char("tracking_token_hash", { length: 64 }).notNull(),
    /** Client-supplied idempotency key (scoped per request) to prevent duplicate orders on retry. */
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    userId: fkId("user_id").references(() => users.id, { onDelete: "set null" }),
    guestEmail: varchar("guest_email", { length: 255 }).notNull(),
    guestPhone: varchar("guest_phone", { length: 32 }).notNull(),
    status: mysqlEnum("status", ORDER_STATUS_VALUES).notNull().default("pending_payment"),
    paymentStatus: mysqlEnum("payment_status", PAYMENT_STATUS_VALUES).notNull().default("pending"),
    currency: char("currency", { length: 3 }).notNull().default("INR"),
    subtotalPaise: paise("subtotal_paise").notNull(),
    discountPaise: paise("discount_paise").notNull().default(0),
    shippingPaise: paise("shipping_paise").notNull().default(0),
    taxPaise: paise("tax_paise").notNull().default(0),
    totalPaise: paise("total_paise").notNull(),
    couponId: fkId("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    couponCodeSnapshot: varchar("coupon_code_snapshot", { length: 64 }),
    shippingRuleSnapshot: text("shipping_rule_snapshot"),
    taxConfigSnapshot: text("tax_config_snapshot"),
    customerNotes: varchar("customer_notes", { length: 500 }),
    courierName: varchar("courier_name", { length: 120 }),
    trackingId: varchar("tracking_id", { length: 120 }),
    trackingUrl: varchar("tracking_url", { length: 500 }),
    estimatedDeliveryDate: varchar("estimated_delivery_date", { length: 32 }),
    reservationExpiresAt: utcDatetime("reservation_expires_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_orders_order_number").on(t.orderNumber),
    uniqueIndex("uq_orders_tracking_token_hash").on(t.trackingTokenHash),
    uniqueIndex("uq_orders_idempotency_key").on(t.idempotencyKey),
    index("idx_orders_user_created").on(t.userId, t.createdAt),
    index("idx_orders_status_created").on(t.status, t.createdAt),
    index("idx_orders_guest_email").on(t.guestEmail),
  ],
);

export const couponUsage = mysqlTable(
  "coupon_usage",
  {
    id: pk(),
    couponId: fkId("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "restrict" }),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    userId: fkId("user_id").references(() => users.id, { onDelete: "set null" }),
    guestEmail: varchar("guest_email", { length: 255 }).notNull(),
    discountPaise: paise("discount_paise").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_coupon_usage_order_id").on(t.orderId),
    index("idx_coupon_usage_coupon_user").on(t.couponId, t.userId),
    index("idx_coupon_usage_coupon_email").on(t.couponId, t.guestEmail),
  ],
);

/** Immutable snapshots of purchased lines so later catalogue edits never alter order history. */
export const orderItems = mysqlTable(
  "order_items",
  {
    id: pk(),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    productId: fkId("product_id").references(() => products.id, { onDelete: "set null" }),
    variantId: fkId("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    productSlugSnapshot: varchar("product_slug_snapshot", { length: 160 }).notNull(),
    productNameSnapshot: varchar("product_name_snapshot", { length: 180 }).notNull(),
    variantLabelSnapshot: varchar("variant_label_snapshot", { length: 80 }).notNull(),
    skuSnapshot: varchar("sku_snapshot", { length: 80 }).notNull(),
    unitPricePaise: paise("unit_price_paise").notNull(),
    quantity: int("quantity", { unsigned: true }).notNull(),
    lineTotalPaise: paise("line_total_paise").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("idx_order_items_order_id").on(t.orderId)],
);

export const orderAddresses = mysqlTable(
  "order_addresses",
  {
    id: pk(),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    kind: mysqlEnum("kind", ["shipping", "billing"]).notNull().default("shipping"),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    line1: varchar("line1", { length: 255 }).notNull(),
    line2: varchar("line2", { length: 255 }),
    city: varchar("city", { length: 100 }).notNull(),
    district: varchar("district", { length: 100 }).notNull(),
    stateCode: char("state_code", { length: 2 }).notNull(),
    stateName: varchar("state_name", { length: 80 }).notNull(),
    pincode: varchar("pincode", { length: 10 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_order_addresses_order_kind").on(t.orderId, t.kind)],
);

export const orderStatusHistory = mysqlTable(
  "order_status_history",
  {
    id: pk(),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    fromStatus: mysqlEnum("from_status", ORDER_STATUS_VALUES),
    toStatus: mysqlEnum("to_status", ORDER_STATUS_VALUES).notNull(),
    note: varchar("note", { length: 255 }),
    actorType: mysqlEnum("actor_type", ["system", "customer", "admin", "webhook"]).notNull().default("system"),
    actorId: varchar("actor_id", { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index("idx_order_status_history_order_created").on(t.orderId, t.createdAt)],
);

/** Tracks active stock reservations per order so expired pending orders safely release stock. */
export const inventoryReservations = mysqlTable(
  "inventory_reservations",
  {
    id: pk(),
    publicId: publicId(),
    variantId: fkId("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    quantity: int("quantity", { unsigned: true }).notNull(),
    status: mysqlEnum("status", ["active", "committed", "released", "expired"]).notNull().default("active"),
    expiresAt: utcDatetime("expires_at").notNull(),
    releasedAt: utcDatetime("released_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_inventory_reservations_order_status").on(t.orderId, t.status),
    index("idx_inventory_reservations_status_expires").on(t.status, t.expiresAt),
    index("idx_inventory_reservations_variant_status").on(t.variantId, t.status),
  ],
);

export const payments = mysqlTable(
  "payments",
  {
    id: pk(),
    publicId: publicId(),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: varchar("provider", { length: 32 }).notNull().default("razorpay"),
    providerOrderId: varchar("provider_order_id", { length: 128 }),
    providerPaymentId: varchar("provider_payment_id", { length: 128 }),
    amountPaise: paise("amount_paise").notNull(),
    currency: char("currency", { length: 3 }).notNull().default("INR"),
    status: mysqlEnum("status", ["created", "pending", "authorized", "captured", "failed", "refunded"]).notNull().default("created"),
    failureReason: varchar("failure_reason", { length: 255 }),
    capturedAt: utcDatetime("captured_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_payments_provider_order_id").on(t.providerOrderId),
    uniqueIndex("uq_payments_provider_payment_id").on(t.providerPaymentId),
    index("idx_payments_order_id").on(t.orderId),
  ],
);

export const PAYMENT_EVENT_STATUS_VALUES = ["received", "processing", "processed", "failed"] as const;
export type PaymentEventStatus = (typeof PAYMENT_EVENT_STATUS_VALUES)[number];

export const paymentEvents = mysqlTable(
  "payment_events",
  {
    id: pk(),
    provider: varchar("provider", { length: 32 }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 128 }).notNull(),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    status: mysqlEnum("status", PAYMENT_EVENT_STATUS_VALUES).notNull().default("received"),
    attempts: int("attempts", { unsigned: true }).notNull().default(0),
    lockedAt: utcDatetime("locked_at"),
    lastError: varchar("last_error", { length: 255 }),
    paymentId: fkId("payment_id").references(() => payments.id, { onDelete: "set null" }),
    orderId: fkId("order_id").references(() => orders.id, { onDelete: "set null" }),
    payloadJson: text("payload_json").notNull(),
    processedAt: utcDatetime("processed_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_payment_events_provider_event").on(t.provider, t.providerEventId),
    index("idx_payment_events_order_id").on(t.orderId),
    index("idx_payment_events_status_locked").on(t.status, t.lockedAt),
  ],
);

export const PAYMENT_REFUND_STATUS_VALUES = ["pending", "uncertain", "processed", "failed"] as const;
export type PaymentRefundStatus = (typeof PAYMENT_REFUND_STATUS_VALUES)[number];

export const paymentRefunds = mysqlTable(
  "payment_refunds",
  {
    id: pk(),
    publicId: publicId(),
    orderId: fkId("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    paymentId: fkId("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    provider: varchar("provider", { length: 32 }).notNull().default("razorpay"),
    providerRefundId: varchar("provider_refund_id", { length: 128 }),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    requestPayloadJson: text("request_payload_json").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    currency: char("currency", { length: 3 }).notNull().default("INR"),
    reason: varchar("reason", { length: 255 }),
    status: mysqlEnum("status", PAYMENT_REFUND_STATUS_VALUES).notNull().default("pending"),
    failureReason: varchar("failure_reason", { length: 255 }),
    initiatedByAdminId: fkId("initiated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    lockedAt: utcDatetime("locked_at"),
    lastReconciledAt: utcDatetime("last_reconciled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_payment_refunds_idempotency_key").on(t.idempotencyKey),
    uniqueIndex("uq_payment_refunds_provider_refund_id").on(t.providerRefundId),
    index("idx_payment_refunds_order_status").on(t.orderId, t.status),
    index("idx_payment_refunds_status_updated").on(t.status, t.updatedAt),
  ],
);
