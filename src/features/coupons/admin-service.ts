import "server-only";
import { and, desc, eq, gt, isNotNull, isNull, like, lt, lte, gte, or, sql, type SQL } from "drizzle-orm";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import { classifyDbError, getDb, isDuplicateKeyError, withTransaction, type FazccoDb } from "@/lib/db";
import { coupons, couponUsage, orders } from "@/lib/db/schema";
import { ConflictError, DatabaseUnavailableError, NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type AdminCouponStatusFilter = "all" | "active" | "inactive" | "scheduled" | "expired";
export type AdminCouponComputedStatus = "active" | "inactive" | "scheduled" | "expired";

export type AdminCouponListQuery = {
  q?: string;
  status?: AdminCouponStatusFilter;
  page?: number;
  pageSize?: number;
};

export type AdminCouponDto = {
  publicId: string;
  code: string;
  description: string | null;
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  usageLimit: number | null;
  perUserLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  computedStatus: AdminCouponComputedStatus;
  createdAt: string;
  updatedAt: string;
};

export type AdminCouponUsageEntryDto = {
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  guestEmail: string;
  customerType: "registered" | "guest";
  discountPaise: number;
  createdAt: string;
};

export type AdminCouponDetailDto = AdminCouponDto & {
  recentUsages: AdminCouponUsageEntryDto[];
};

export type AdminCouponSummary = {
  totalCount: number;
  activeCount: number;
  inactiveCount: number;
  scheduledCount: number;
  expiredCount: number;
  totalRedemptions: number;
};

export type AdminCouponListResult = {
  items: AdminCouponDto[];
  summary: AdminCouponSummary;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type AdminActorContext = {
  adminPublicId: string;
  ip?: string | null;
};

export type CreateAdminCouponInput = {
  code: string;
  description?: string | null;
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxDiscountPaise?: number | null;
  minOrderPaise?: number;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  isActive?: boolean;
};

export type PatchAdminCouponInput = {
  code?: string;
  description?: string | null;
  discountType?: "percentage" | "fixed";
  discountValue?: number;
  maxDiscountPaise?: number | null;
  minOrderPaise?: number;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  isActive?: boolean;
};

export function computeCouponStatus(
  row: Pick<typeof coupons.$inferSelect, "isActive" | "startsAt" | "expiresAt">,
  now = new Date(),
): AdminCouponComputedStatus {
  if (row.expiresAt && row.expiresAt.getTime() < now.getTime()) {
    return "expired";
  }
  if (!row.isActive) {
    return "inactive";
  }
  if (row.startsAt && row.startsAt.getTime() > now.getTime()) {
    return "scheduled";
  }
  return "active";
}

function toDto(row: typeof coupons.$inferSelect, now = new Date()): AdminCouponDto {
  return {
    publicId: row.publicId,
    code: row.code,
    description: row.description,
    discountType: row.discountType,
    discountValue: row.discountValue,
    maxDiscountPaise: row.maxDiscountPaise,
    minOrderPaise: row.minOrderPaise,
    usageLimit: row.usageLimit,
    perUserLimit: row.perUserLimit,
    usedCount: row.usedCount,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    isActive: row.isActive,
    computedStatus: computeCouponStatus(row, now),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function normalizeCode(raw: string): string {
  const code = raw.trim().toUpperCase();
  if (code.length < 2 || code.length > 64 || !/^[A-Z0-9_-]+$/.test(code)) {
    throw new ValidationError("Coupon code must be 2–64 characters using letters, numbers, hyphens, or underscores.");
  }
  return code;
}

function parseOptionalDate(raw: string | null | undefined, label: string): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`Invalid ${label}.`);
  }
  return parsed;
}

function assertCouponInvariants(params: {
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  usageLimit: number | null;
  perUserLimit: number | null;
  startsAt: Date | null;
  expiresAt: Date | null;
}): void {
  if (!Number.isInteger(params.discountValue) || params.discountValue < 1) {
    throw new ValidationError("Discount value must be a positive integer.");
  }
  if (params.discountType === "percentage" && params.discountValue > 100) {
    throw new ValidationError("Percentage discount must be between 1 and 100.");
  }
  if (params.discountType === "fixed" && params.discountValue > 100_000_000) {
    throw new ValidationError("Fixed discount cannot exceed ₹10,00,000.");
  }
  if (params.maxDiscountPaise !== null && (!Number.isInteger(params.maxDiscountPaise) || params.maxDiscountPaise < 0)) {
    throw new ValidationError("Maximum discount must be a non-negative integer in paise.");
  }
  if (!Number.isInteger(params.minOrderPaise) || params.minOrderPaise < 0) {
    throw new ValidationError("Minimum order amount must be a non-negative integer in paise.");
  }
  if (params.usageLimit !== null && (!Number.isInteger(params.usageLimit) || params.usageLimit < 1)) {
    throw new ValidationError("Usage limit must be a positive integer.");
  }
  if (params.perUserLimit !== null && (!Number.isInteger(params.perUserLimit) || params.perUserLimit < 1)) {
    throw new ValidationError("Per-customer limit must be a positive integer.");
  }
  if (params.startsAt && params.expiresAt && params.startsAt.getTime() >= params.expiresAt.getTime()) {
    throw new ValidationError("Start date must be earlier than expiry date.");
  }
}

function buildStatusCondition(status: AdminCouponStatusFilter, now: Date): SQL | undefined {
  switch (status) {
    case "active":
      return and(
        eq(coupons.isActive, true),
        or(isNull(coupons.startsAt), lte(coupons.startsAt, now)),
        or(isNull(coupons.expiresAt), gte(coupons.expiresAt, now)),
      );
    case "inactive":
      return and(eq(coupons.isActive, false), or(isNull(coupons.expiresAt), gte(coupons.expiresAt, now)));
    case "scheduled":
      return and(
        eq(coupons.isActive, true),
        isNotNull(coupons.startsAt),
        gt(coupons.startsAt, now),
        or(isNull(coupons.expiresAt), gte(coupons.expiresAt, now)),
      );
    case "expired":
      return and(isNotNull(coupons.expiresAt), lt(coupons.expiresAt, now));
    default:
      return undefined;
  }
}

export async function listAdminCoupons(
  query: AdminCouponListQuery = {},
  db: FazccoDb = getDb(),
  now = new Date(),
): Promise<AdminCouponListResult> {
  try {
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const pageSize = Math.max(1, Math.min(100, Math.floor(query.pageSize ?? 20)));
    const status = query.status ?? "all";
    const q = query.q?.trim();

    const conditions: SQL[] = [];
    if (q) {
      const pattern = `%${q}%`;
      const searchCond = or(like(coupons.code, pattern), like(coupons.description, pattern));
      if (searchCond) conditions.push(searchCond);
    }
    const statusCond = buildStatusCondition(status, now);
    if (statusCond) conditions.push(statusCond);

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [allForSummary, countRows, rows] = await Promise.all([
      db
        .select({
          isActive: coupons.isActive,
          startsAt: coupons.startsAt,
          expiresAt: coupons.expiresAt,
          usedCount: coupons.usedCount,
        })
        .from(coupons),
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(coupons)
        .where(whereClause),
      db
        .select()
        .from(coupons)
        .where(whereClause)
        .orderBy(desc(coupons.createdAt), desc(coupons.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);

    const summary: AdminCouponSummary = {
      totalCount: allForSummary.length,
      activeCount: 0,
      inactiveCount: 0,
      scheduledCount: 0,
      expiredCount: 0,
      totalRedemptions: 0,
    };

    for (const r of allForSummary) {
      summary.totalRedemptions += r.usedCount;
      const computed = computeCouponStatus(r, now);
      if (computed === "active") summary.activeCount++;
      else if (computed === "inactive") summary.inactiveCount++;
      else if (computed === "scheduled") summary.scheduledCount++;
      else summary.expiredCount++;
    }

    const total = Number(countRows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      items: rows.map((r) => toDto(r, now)),
      summary,
      total,
      page,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError();
    }
    throw err;
  }
}

export async function getAdminCouponByPublicId(
  publicId: string,
  db: FazccoDb = getDb(),
  now = new Date(),
): Promise<AdminCouponDetailDto> {
  try {
    const rows = await db.select().from(coupons).where(eq(coupons.publicId, publicId.trim())).limit(1);
    const row = rows[0];
    if (!row) {
      throw new NotFoundError("Coupon not found.");
    }

    const usageRows = await db
      .select({
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
        paymentStatus: orders.paymentStatus,
        guestEmail: couponUsage.guestEmail,
        userId: couponUsage.userId,
        discountPaise: couponUsage.discountPaise,
        createdAt: couponUsage.createdAt,
      })
      .from(couponUsage)
      .innerJoin(orders, eq(couponUsage.orderId, orders.id))
      .where(eq(couponUsage.couponId, row.id))
      .orderBy(desc(couponUsage.createdAt))
      .limit(20);

    return {
      ...toDto(row, now),
      recentUsages: usageRows.map((u) => ({
        orderNumber: u.orderNumber,
        orderStatus: u.orderStatus,
        paymentStatus: u.paymentStatus,
        guestEmail: u.guestEmail,
        customerType: u.userId ? "registered" : "guest",
        discountPaise: u.discountPaise,
        createdAt: u.createdAt.toISOString(),
      })),
    };
  } catch (err) {
    if (err instanceof NotFoundError) throw err;
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError();
    }
    throw err;
  }
}

export async function createAdminCoupon(
  input: CreateAdminCouponInput,
  actor: AdminActorContext,
  db: FazccoDb = getDb(),
): Promise<AdminCouponDto> {
  const code = normalizeCode(input.code);
  const startsAt = parseOptionalDate(input.startsAt, "start date");
  const expiresAt = parseOptionalDate(input.expiresAt, "expiry date");
  const maxDiscountPaise = input.discountType === "percentage" ? (input.maxDiscountPaise ?? null) : null;
  const minOrderPaise = input.minOrderPaise ?? 0;
  const usageLimit = input.usageLimit ?? null;
  const perUserLimit = input.perUserLimit ?? null;
  const isActive = input.isActive ?? true;
  const description = input.description?.trim() || null;

  assertCouponInvariants({
    discountType: input.discountType,
    discountValue: input.discountValue,
    maxDiscountPaise,
    minOrderPaise,
    usageLimit,
    perUserLimit,
    startsAt,
    expiresAt,
  });

  try {
    const created = await withTransaction(async (tx) => {
      const existing = await tx.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, code)).limit(1);
      if (existing[0]) {
        throw new ConflictError(`Coupon code "${code}" already exists.`);
      }

      const now = new Date();
      const publicId = ulid(now.getTime());

      await tx.insert(coupons).values({
        publicId,
        code,
        description,
        discountType: input.discountType,
        discountValue: input.discountValue,
        maxDiscountPaise,
        minOrderPaise,
        usageLimit,
        perUserLimit,
        usedCount: 0,
        startsAt,
        expiresAt,
        isActive,
        createdAt: now,
        updatedAt: now,
      });

      const rows = await tx.select().from(coupons).where(eq(coupons.publicId, publicId)).limit(1);
      const row = rows[0]!;

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "coupon.created",
        entityType: "coupon",
        entityId: row.publicId,
        metadata: {
          code: row.code,
          discountType: row.discountType,
          discountValue: row.discountValue,
          maxDiscountPaise: row.maxDiscountPaise,
          minOrderPaise: row.minOrderPaise,
          usageLimit: row.usageLimit,
          perUserLimit: row.perUserLimit,
          isActive: row.isActive,
        },
        ip: actor.ip,
      });

      return row;
    }, db);

    return toDto(created);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError(`Coupon code "${code}" already exists.`);
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError();
    }
    throw err;
  }
}

export async function patchAdminCoupon(
  publicId: string,
  input: PatchAdminCouponInput,
  actor: AdminActorContext,
  db: FazccoDb = getDb(),
): Promise<AdminCouponDto> {
  try {
    const updated = await withTransaction(async (tx) => {
      const existingRows = await tx.select().from(coupons).where(eq(coupons.publicId, publicId.trim())).limit(1);
      const existing = existingRows[0];
      if (!existing) {
        throw new NotFoundError("Coupon not found.");
      }

      const nextCode = input.code !== undefined ? normalizeCode(input.code) : existing.code;
      if (nextCode !== existing.code) {
        const dupRows = await tx.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, nextCode)).limit(1);
        if (dupRows[0]) {
          throw new ConflictError(`Coupon code "${nextCode}" already exists.`);
        }
      }

      const nextDiscountType = input.discountType ?? existing.discountType;
      const nextDiscountValue = input.discountValue ?? existing.discountValue;
      const nextMaxDiscountPaise =
        nextDiscountType === "percentage"
          ? input.maxDiscountPaise !== undefined
            ? input.maxDiscountPaise
            : existing.maxDiscountPaise
          : null;
      const nextMinOrderPaise = input.minOrderPaise !== undefined ? input.minOrderPaise : existing.minOrderPaise;
      const nextUsageLimit = input.usageLimit !== undefined ? input.usageLimit : existing.usageLimit;
      const nextPerUserLimit = input.perUserLimit !== undefined ? input.perUserLimit : existing.perUserLimit;
      const nextStartsAt = input.startsAt !== undefined ? parseOptionalDate(input.startsAt, "start date") : existing.startsAt;
      const nextExpiresAt = input.expiresAt !== undefined ? parseOptionalDate(input.expiresAt, "expiry date") : existing.expiresAt;
      const nextIsActive = input.isActive !== undefined ? input.isActive : existing.isActive;
      const nextDescription =
        input.description !== undefined ? input.description?.trim() || null : existing.description;

      assertCouponInvariants({
        discountType: nextDiscountType,
        discountValue: nextDiscountValue,
        maxDiscountPaise: nextMaxDiscountPaise,
        minOrderPaise: nextMinOrderPaise,
        usageLimit: nextUsageLimit,
        perUserLimit: nextPerUserLimit,
        startsAt: nextStartsAt,
        expiresAt: nextExpiresAt,
      });

      const now = new Date();
      await tx
        .update(coupons)
        .set({
          code: nextCode,
          description: nextDescription,
          discountType: nextDiscountType,
          discountValue: nextDiscountValue,
          maxDiscountPaise: nextMaxDiscountPaise,
          minOrderPaise: nextMinOrderPaise,
          usageLimit: nextUsageLimit,
          perUserLimit: nextPerUserLimit,
          startsAt: nextStartsAt,
          expiresAt: nextExpiresAt,
          isActive: nextIsActive,
          updatedAt: now,
        })
        .where(eq(coupons.id, existing.id));

      const afterRows = await tx.select().from(coupons).where(eq(coupons.id, existing.id)).limit(1);
      const after = afterRows[0]!;

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "coupon.updated",
        entityType: "coupon",
        entityId: after.publicId,
        metadata: {
          code: after.code,
          isActive: after.isActive,
          discountType: after.discountType,
          discountValue: after.discountValue,
          usageLimit: after.usageLimit,
          perUserLimit: after.perUserLimit,
        },
        ip: actor.ip,
      });

      return after;
    }, db);

    return toDto(updated);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ConflictError || err instanceof ValidationError) throw err;
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("A coupon with that code already exists.");
    }
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError();
    }
    throw err;
  }
}

export async function deleteAdminCoupon(
  publicId: string,
  actor: AdminActorContext,
  db: FazccoDb = getDb(),
): Promise<{ deleted: true; publicId: string; code: string }> {
  try {
    return await withTransaction(async (tx) => {
      const existingRows = await tx.select().from(coupons).where(eq(coupons.publicId, publicId.trim())).limit(1);
      const existing = existingRows[0];
      if (!existing) {
        throw new NotFoundError("Coupon not found.");
      }

      if (existing.usedCount > 0) {
        throw new ConflictError("This coupon has already been redeemed and cannot be deleted. Deactivate it instead.");
      }

      const usageRows = await tx
        .select({ count: sql<number>`COUNT(*)` })
        .from(couponUsage)
        .where(eq(couponUsage.couponId, existing.id));
      if (Number(usageRows[0]?.count ?? 0) > 0) {
        throw new ConflictError("This coupon has usage records and cannot be deleted. Deactivate it instead.");
      }

      await tx.delete(coupons).where(eq(coupons.id, existing.id));

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "coupon.deleted",
        entityType: "coupon",
        entityId: existing.publicId,
        metadata: { code: existing.code },
        ip: actor.ip,
      });

      return { deleted: true as const, publicId: existing.publicId, code: existing.code };
    }, db);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ConflictError) throw err;
    if (classifyDbError(err) === "unavailable") {
      throw new DatabaseUnavailableError();
    }
    throw err;
  }
}
