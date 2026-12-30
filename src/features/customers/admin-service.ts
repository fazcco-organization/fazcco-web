import "server-only";
import { createHmac } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import { revokeAllCustomerSessions } from "@/lib/auth/customer-auth";
import { timingSafeEqualStrings } from "@/lib/auth/tokens";
import { classifyDbError, getDb, withTransaction, type FazccoDb } from "@/lib/db";
import {
  addresses,
  customerSessions,
  orderAddresses,
  orders,
  users,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/db/schema";
import { DatabaseUnavailableError, NotFoundError, ValidationError } from "@/lib/errors";

export type AdminCustomerType = "registered" | "guest";
export type AdminCustomerStatus = "active" | "inactive" | "not_applicable";
export type AdminCustomerSort = "created_desc" | "created_asc" | "spent_desc" | "orders_desc";

export type AdminCustomerListQuery = {
  q?: string;
  type?: "all" | AdminCustomerType;
  status?: "all" | "active" | "inactive";
  sort?: AdminCustomerSort;
  page?: number;
  pageSize?: number;
};

export type AdminCustomerSummaryDto = {
  id: string;
  customerType: AdminCustomerType;
  name: string;
  email: string;
  phone: string | null;
  accountStatus: AdminCustomerStatus;
  emailVerified: boolean;
  dateAt: Date;
  totalOrders: number;
  lifetimeSpentPaise: number;
};

export type AdminCustomerListSummary = {
  totalCustomers: number;
  registeredCustomers: number;
  guestCustomers: number;
};

export type AdminCustomerListResult = {
  items: AdminCustomerSummaryDto[];
  summary: AdminCustomerListSummary;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type AdminCustomerAddressDto = {
  publicId?: string;
  label?: string | null;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  district: string;
  stateCode: string;
  stateName?: string;
  pincode: string;
  isDefault?: boolean;
};

export type AdminCustomerOrderDto = {
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  totalPaise: number;
  currency: string;
  createdAt: Date;
};

export type AdminCustomerDetailDto = {
  id: string;
  customerType: AdminCustomerType;
  name: string;
  email: string;
  phone: string | null;
  accountStatus: AdminCustomerStatus;
  emailVerified: boolean;
  registeredAt: Date | null;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
  totalOrders: number;
  lifetimeSpentPaise: number;
  savedAddresses: AdminCustomerAddressDto[];
  recentShippingAddresses: AdminCustomerAddressDto[];
  orders: AdminCustomerOrderDto[];
};

export type AdminCustomerActor = {
  adminPublicId: string;
  ip?: string | null;
};

const toInt = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

const toDate = (value: unknown): Date => {
  if (value instanceof Date) return value;
  const d = new Date(String(value ?? ""));
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
};

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

function getGuestHmacSecret(): string {
  return (
    process.env.CRON_SECRET?.trim() ||
    process.env.RAZORPAY_KEY_SECRET?.trim() ||
    process.env.DB_PASSWORD?.trim() ||
    "fazcco-guest-customer-hmac-key"
  );
}

export function normalizeGuestEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Generates an opaque, deterministic, URL-safe identifier for a guest customer
 * from their normalized email using a keyed HMAC-SHA256.
 */
export function computeGuestCustomerId(email: string): string {
  const normalized = normalizeGuestEmail(email);
  const digest = createHmac("sha256", getGuestHmacSecret())
    .update(`fazcco:guest:${normalized}`, "utf8")
    .digest("base64url");
  return `gst_${digest}`;
}

export function computeRegisteredCustomerId(publicId: string): string {
  return `reg_${publicId}`;
}

export function parseAdminCustomerIdentifier(
  identifier: string,
): { kind: "registered"; publicId: string } | { kind: "guest"; hmacId: string } {
  const trimmed = identifier.trim();
  if (/^reg_[0-9A-HJKMNP-TV-Z]{26}$/.test(trimmed)) {
    return { kind: "registered", publicId: trimmed.slice(4) };
  }
  if (/^gst_[A-Za-z0-9_-]{43}$/.test(trimmed)) {
    return { kind: "guest", hmacId: trimmed };
  }
  throw new ValidationError("Invalid customer identifier.");
}

function deduplicateShippingAddresses(
  rows: (typeof orderAddresses.$inferSelect)[],
): AdminCustomerAddressDto[] {
  const seen = new Set<string>();
  const result: AdminCustomerAddressDto[] = [];
  for (const r of rows) {
    const key = [
      r.fullName.trim().toLowerCase(),
      r.phone.trim(),
      r.line1.trim().toLowerCase(),
      (r.line2 ?? "").trim().toLowerCase(),
      r.city.trim().toLowerCase(),
      r.stateCode.trim().toUpperCase(),
      r.pincode.trim(),
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      fullName: r.fullName,
      phone: r.phone,
      line1: r.line1,
      line2: r.line2,
      city: r.city,
      district: r.district,
      stateCode: r.stateCode,
      stateName: r.stateName,
      pincode: r.pincode,
    });
  }
  return result;
}

function isPaidLifetimeOrder(o: { paymentStatus: PaymentStatus; status: OrderStatus }): boolean {
  return o.paymentStatus === "paid" && o.status !== "cancelled" && o.status !== "refunded";
}

function extractExecuteRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    if (result.length > 0 && Array.isArray(result[0])) {
      return result[0] as T[];
    }
    return result as T[];
  }
  return [];
}

function buildRegisteredWhereSql(statusFilter: "all" | "active" | "inactive", searchTerm: string): SQL {
  const parts: SQL[] = [];
  if (statusFilter === "active") {
    parts.push(sql`${users.isActive} = true`);
  } else if (statusFilter === "inactive") {
    parts.push(sql`${users.isActive} = false`);
  }
  if (searchTerm) {
    const pattern = `%${escapeLike(searchTerm)}%`;
    parts.push(
      sql`(${users.name} LIKE ${pattern} OR ${users.email} LIKE ${pattern} OR ${users.phone} LIKE ${pattern})`,
    );
  }
  if (parts.length === 0) return sql`1 = 1`;
  return sql.join(parts, sql` AND `);
}

function buildGuestHavingSql(searchTerm: string): SQL | null {
  if (!searchTerm) return null;
  const pattern = `%${escapeLike(searchTerm)}%`;
  return sql`(
    LOWER(SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(NULLIF(TRIM(${orderAddresses.fullName}), ''), 'Guest') ORDER BY ${orders.createdAt} DESC, ${orders.id} DESC SEPARATOR '|||'), '|||', 1)) LIKE LOWER(${pattern})
    OR LOWER(${orders.guestEmail}) LIKE LOWER(${pattern})
    OR LOWER(SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(${orders.guestPhone}, '') ORDER BY ${orders.createdAt} DESC, ${orders.id} DESC SEPARATOR '|||'), '|||', 1)) LIKE LOWER(${pattern})
  )`;
}

function buildOrderBySql(sort: AdminCustomerSort): SQL {
  switch (sort) {
    case "created_asc":
      return sql`dateAt ASC, email ASC, customerType ASC`;
    case "spent_desc":
      return sql`lifetimeSpentPaise DESC, totalOrders DESC, dateAt DESC, email ASC, customerType ASC`;
    case "orders_desc":
      return sql`totalOrders DESC, lifetimeSpentPaise DESC, dateAt DESC, email ASC, customerType ASC`;
    case "created_desc":
    default:
      return sql`dateAt DESC, email ASC, customerType ASC`;
  }
}

type CustomerUnionRow = {
  customerType: AdminCustomerType;
  publicId: string | null;
  name: string | null;
  email: string;
  phone: string | null;
  isActive: number | boolean;
  emailVerified: number | boolean;
  dateAt: Date | string;
  totalOrders: number | string;
  lifetimeSpentPaise: number | string;
};

export async function listAdminCustomers(
  opts: AdminCustomerListQuery = {},
  db: FazccoDb = getDb(),
): Promise<AdminCustomerListResult> {
  try {
    const typeFilter = opts.type ?? "all";
    const statusFilter = opts.status ?? "all";
    const sort = opts.sort ?? "created_desc";
    const pageSize = Math.max(1, Math.min(100, opts.pageSize ?? 20));
    const page = Math.max(1, opts.page ?? 1);
    const searchTerm = opts.q?.trim() ?? "";

    const [regCountRows, guestCountRows] = await Promise.all([
      db.select({ count: sql<number>`COUNT(*)` }).from(users),
      db
        .select({ count: sql<number>`COUNT(DISTINCT ${orders.guestEmail})` })
        .from(orders)
        .where(isNull(orders.userId)),
    ]);

    const registeredCustomers = toInt(regCountRows[0]?.count);
    const guestCustomers = toInt(guestCountRows[0]?.count);
    const summary: AdminCustomerListSummary = {
      totalCustomers: registeredCustomers + guestCustomers,
      registeredCustomers,
      guestCustomers,
    };

    const includeRegistered = typeFilter !== "guest";
    const includeGuest = typeFilter !== "registered" && statusFilter === "all";

    if (!includeRegistered && !includeGuest) {
      return { items: [], summary, total: 0, page: 1, pageSize, totalPages: 1 };
    }

    const regWhereSql = buildRegisteredWhereSql(statusFilter, searchTerm);
    const guestHavingSql = buildGuestHavingSql(searchTerm);

    const [filteredRegCount, filteredGuestCount] = await Promise.all([
      includeRegistered
        ? db
            .execute(sql`SELECT COUNT(*) AS count FROM ${users} WHERE ${regWhereSql}`)
            .then((res) => toInt(extractExecuteRows<{ count: number | string }>(res)[0]?.count))
        : Promise.resolve(0),
      includeGuest
        ? guestHavingSql
          ? db
              .execute(
                sql`SELECT COUNT(*) AS count FROM (
                  SELECT ${orders.guestEmail}
                  FROM ${orders}
                  LEFT JOIN ${orderAddresses} ON ${orderAddresses.orderId} = ${orders.id} AND ${orderAddresses.kind} = 'shipping'
                  WHERE ${orders.userId} IS NULL
                  GROUP BY ${orders.guestEmail}
                  HAVING ${guestHavingSql}
                ) AS filtered_guests`,
              )
              .then((res) => toInt(extractExecuteRows<{ count: number | string }>(res)[0]?.count))
          : Promise.resolve(guestCustomers)
        : Promise.resolve(0),
    ]);

    const total = filteredRegCount + filteredGuestCount;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    if (total === 0) {
      return { items: [], summary, total: 0, page: 1, pageSize, totalPages: 1 };
    }

    const regBranchSql = sql`
      SELECT
        'registered' AS customerType,
        ${users.publicId} AS publicId,
        ${users.name} AS name,
        ${users.email} AS email,
        ${users.phone} AS phone,
        ${users.isActive} AS isActive,
        IF(${users.emailVerifiedAt} IS NOT NULL, 1, 0) AS emailVerified,
        ${users.createdAt} AS dateAt,
        COUNT(${orders.id}) AS totalOrders,
        COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' AND ${orders.status} NOT IN ('cancelled', 'refunded') THEN ${orders.totalPaise} ELSE 0 END), 0) AS lifetimeSpentPaise
      FROM ${users}
      LEFT JOIN ${orders} ON ${orders.userId} = ${users.id}
      WHERE ${regWhereSql}
      GROUP BY ${users.id}
    `;

    const guestBranchSql = sql`
      SELECT
        'guest' AS customerType,
        NULL AS publicId,
        SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(NULLIF(TRIM(${orderAddresses.fullName}), ''), 'Guest') ORDER BY ${orders.createdAt} DESC, ${orders.id} DESC SEPARATOR '|||'), '|||', 1) AS name,
        LOWER(TRIM(${orders.guestEmail})) AS email,
        NULLIF(SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(${orders.guestPhone}, '') ORDER BY ${orders.createdAt} DESC, ${orders.id} DESC SEPARATOR '|||'), '|||', 1), '') AS phone,
        0 AS isActive,
        0 AS emailVerified,
        MIN(${orders.createdAt}) AS dateAt,
        COUNT(${orders.id}) AS totalOrders,
        COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' AND ${orders.status} NOT IN ('cancelled', 'refunded') THEN ${orders.totalPaise} ELSE 0 END), 0) AS lifetimeSpentPaise
      FROM ${orders}
      LEFT JOIN ${orderAddresses} ON ${orderAddresses.orderId} = ${orders.id} AND ${orderAddresses.kind} = 'shipping'
      WHERE ${orders.userId} IS NULL
      GROUP BY ${orders.guestEmail}
      ${guestHavingSql ? sql`HAVING ${guestHavingSql}` : sql``}
    `;

    const unionBodySql =
      includeRegistered && includeGuest
        ? sql`${regBranchSql} UNION ALL ${guestBranchSql}`
        : includeRegistered
          ? regBranchSql
          : guestBranchSql;

    const orderBySql = buildOrderBySql(sort);
    const pageResult = await db.execute(
      sql`SELECT * FROM (${unionBodySql}) AS customers_page ORDER BY ${orderBySql} LIMIT ${pageSize} OFFSET ${offset}`,
    );

    const rows = extractExecuteRows<CustomerUnionRow>(pageResult);
    const items: AdminCustomerSummaryDto[] = rows.map((row) => {
      if (row.customerType === "registered") {
        return {
          id: computeRegisteredCustomerId(String(row.publicId ?? "")),
          customerType: "registered",
          name: String(row.name ?? ""),
          email: String(row.email),
          phone: row.phone ? String(row.phone) : null,
          accountStatus: Boolean(Number(row.isActive)) ? "active" : "inactive",
          emailVerified: Boolean(Number(row.emailVerified)),
          dateAt: toDate(row.dateAt),
          totalOrders: toInt(row.totalOrders),
          lifetimeSpentPaise: toInt(row.lifetimeSpentPaise),
        };
      }

      const email = normalizeGuestEmail(String(row.email));
      return {
        id: computeGuestCustomerId(email),
        customerType: "guest",
        name: row.name?.trim() || "Guest",
        email,
        phone: row.phone?.trim() || null,
        accountStatus: "not_applicable",
        emailVerified: false,
        dateAt: toDate(row.dateAt),
        totalOrders: toInt(row.totalOrders),
        lifetimeSpentPaise: toInt(row.lifetimeSpentPaise),
      };
    });

    return {
      items,
      summary,
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Customers could not be loaded right now.");
    }
    throw err;
  }
}

export async function getAdminCustomerDetail(
  identifier: string,
  db: FazccoDb = getDb(),
): Promise<AdminCustomerDetailDto> {
  const parsed = parseAdminCustomerIdentifier(identifier);

  try {
    if (parsed.kind === "registered") {
      const userRows = await db
        .select({
          id: users.id,
          publicId: users.publicId,
          name: users.name,
          email: users.email,
          phone: users.phone,
          isActive: users.isActive,
          emailVerifiedAt: users.emailVerifiedAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.publicId, parsed.publicId))
        .limit(1);

      const user = userRows[0];
      if (!user) {
        throw new NotFoundError("Customer not found.");
      }

      const [savedAddressRows, orderRows] = await Promise.all([
        db
          .select({
            publicId: addresses.publicId,
            label: addresses.label,
            fullName: addresses.fullName,
            phone: addresses.phone,
            line1: addresses.line1,
            line2: addresses.line2,
            city: addresses.city,
            district: addresses.district,
            stateCode: addresses.stateCode,
            pincode: addresses.pincode,
            isDefault: addresses.isDefault,
          })
          .from(addresses)
          .where(eq(addresses.userId, user.id))
          .orderBy(desc(addresses.isDefault), desc(addresses.updatedAt)),
        db
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            status: orders.status,
            paymentStatus: orders.paymentStatus,
            totalPaise: orders.totalPaise,
            currency: orders.currency,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(eq(orders.userId, user.id))
          .orderBy(desc(orders.createdAt), desc(orders.id)),
      ]);

      const orderIds = orderRows.map((o) => o.id);
      const shippingAddrRows =
        orderIds.length > 0
          ? await db
              .select()
              .from(orderAddresses)
              .where(and(inArray(orderAddresses.orderId, orderIds), eq(orderAddresses.kind, "shipping")))
          : [];

      const orderRank = new Map(orderIds.map((id, idx) => [id, idx]));
      shippingAddrRows.sort((a, b) => (orderRank.get(a.orderId) ?? 0) - (orderRank.get(b.orderId) ?? 0));

      const lifetimeSpentPaise = orderRows.reduce(
        (sum, o) => (isPaidLifetimeOrder(o) ? sum + o.totalPaise : sum),
        0,
      );

      return {
        id: computeRegisteredCustomerId(user.publicId),
        customerType: "registered",
        name: user.name,
        email: user.email,
        phone: user.phone,
        accountStatus: user.isActive ? "active" : "inactive",
        emailVerified: Boolean(user.emailVerifiedAt),
        registeredAt: toDate(user.createdAt),
        firstOrderAt: orderRows.length > 0 ? toDate(orderRows[orderRows.length - 1]!.createdAt) : null,
        lastOrderAt: orderRows.length > 0 ? toDate(orderRows[0]!.createdAt) : null,
        totalOrders: orderRows.length,
        lifetimeSpentPaise,
        savedAddresses: savedAddressRows.map((a) => ({
          publicId: a.publicId,
          label: a.label,
          fullName: a.fullName,
          phone: a.phone,
          line1: a.line1,
          line2: a.line2,
          city: a.city,
          district: a.district,
          stateCode: a.stateCode,
          pincode: a.pincode,
          isDefault: a.isDefault,
        })),
        recentShippingAddresses: deduplicateShippingAddresses(shippingAddrRows),
        orders: orderRows.map((o) => ({
          orderNumber: o.orderNumber,
          status: o.status,
          paymentStatus: o.paymentStatus,
          totalPaise: o.totalPaise,
          currency: o.currency,
          createdAt: toDate(o.createdAt),
        })),
      };
    }

    // Guest customer resolution via opaque HMAC identifier
    const distinctEmails = await db
      .selectDistinct({ guestEmail: orders.guestEmail })
      .from(orders)
      .where(isNull(orders.userId));

    let matchedEmail: string | null = null;
    for (const row of distinctEmails) {
      const candidateId = computeGuestCustomerId(row.guestEmail);
      if (timingSafeEqualStrings(candidateId, parsed.hmacId)) {
        matchedEmail = normalizeGuestEmail(row.guestEmail);
        break;
      }
    }

    if (!matchedEmail) {
      throw new NotFoundError("Customer not found.");
    }

    const orderRows = await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        guestPhone: orders.guestPhone,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        totalPaise: orders.totalPaise,
        currency: orders.currency,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(and(isNull(orders.userId), eq(orders.guestEmail, matchedEmail)))
      .orderBy(desc(orders.createdAt), desc(orders.id));

    if (orderRows.length === 0) {
      throw new NotFoundError("Customer not found.");
    }

    const orderIds = orderRows.map((o) => o.id);
    const shippingAddrRows = await db
      .select()
      .from(orderAddresses)
      .where(and(inArray(orderAddresses.orderId, orderIds), eq(orderAddresses.kind, "shipping")));

    const orderRank = new Map(orderIds.map((id, idx) => [id, idx]));
    shippingAddrRows.sort((a, b) => (orderRank.get(a.orderId) ?? 0) - (orderRank.get(b.orderId) ?? 0));

    const latestAddress = shippingAddrRows[0] ?? null;
    const latestOrder = orderRows[0]!;
    const oldestOrder = orderRows[orderRows.length - 1]!;
    const lifetimeSpentPaise = orderRows.reduce(
      (sum, o) => (isPaidLifetimeOrder(o) ? sum + o.totalPaise : sum),
      0,
    );

    return {
      id: computeGuestCustomerId(matchedEmail),
      customerType: "guest",
      name: latestAddress?.fullName?.trim() || "Guest",
      email: matchedEmail,
      phone: latestOrder.guestPhone?.trim() || latestAddress?.phone?.trim() || null,
      accountStatus: "not_applicable",
      emailVerified: false,
      registeredAt: null,
      firstOrderAt: toDate(oldestOrder.createdAt),
      lastOrderAt: toDate(latestOrder.createdAt),
      totalOrders: orderRows.length,
      lifetimeSpentPaise,
      savedAddresses: [],
      recentShippingAddresses: deduplicateShippingAddresses(shippingAddrRows),
      orders: orderRows.map((o) => ({
        orderNumber: o.orderNumber,
        status: o.status,
        paymentStatus: o.paymentStatus,
        totalPaise: o.totalPaise,
        currency: o.currency,
        createdAt: toDate(o.createdAt),
      })),
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Customer details could not be loaded right now.");
    }
    throw err;
  }
}

export async function setAdminCustomerStatus(
  identifier: string,
  input: { isActive: boolean; reason?: string },
  actor: AdminCustomerActor,
  db: FazccoDb = getDb(),
): Promise<{ customer: AdminCustomerDetailDto; changed: boolean; revokedSessions: number }> {
  const parsed = parseAdminCustomerIdentifier(identifier);
  if (parsed.kind === "guest") {
    throw new ValidationError("Guest customers do not have a registered account status.");
  }

  try {
    const result = await withTransaction(async (tx) => {
      const rows = await tx
        .select({
          id: users.id,
          publicId: users.publicId,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.publicId, parsed.publicId))
        .limit(1);

      const user = rows[0];
      if (!user) {
        throw new NotFoundError("Customer not found.");
      }

      if (user.isActive === input.isActive) {
        return { changed: false, revokedSessions: 0 };
      }

      const now = new Date();
      await tx
        .update(users)
        .set({ isActive: input.isActive, updatedAt: now })
        .where(eq(users.id, user.id));

      let revokedSessions = 0;
      if (!input.isActive) {
        const activeSessionRows = await tx
          .select({ count: sql<number>`COUNT(*)` })
          .from(customerSessions)
          .where(and(eq(customerSessions.userId, user.id), isNull(customerSessions.revokedAt)));
        revokedSessions = toInt(activeSessionRows[0]?.count);
        await revokeAllCustomerSessions(user.id, tx);
      }

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: input.isActive ? "customer.reactivated" : "customer.deactivated",
        entityType: "customer",
        entityId: user.publicId,
        metadata: {
          previousIsActive: user.isActive,
          nextIsActive: input.isActive,
          revokedSessions,
          ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
        },
        ip: actor.ip,
      });

      return { changed: true, revokedSessions };
    }, db);

    const customer = await getAdminCustomerDetail(identifier, db);
    return {
      customer,
      changed: result.changed,
      revokedSessions: result.revokedSessions,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError("Customer status could not be updated right now.");
    }
    throw err;
  }
}
