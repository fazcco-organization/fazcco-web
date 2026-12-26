import "server-only";
import { eq } from "drizzle-orm";
import { INDIA_STATES } from "@/config/india-states";
import { recordAdminAuditLogInTx } from "@/features/admin/audit";
import { getStateName } from "@/features/shipping/service";
import { getDb, withTransaction, type DbExecutor, type FazccoDb } from "@/lib/db";
import { shippingRules } from "@/lib/db/schema";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type AdminShippingStatusFilter = "all" | "active" | "inactive" | "unconfigured";

export type AdminShippingRuleDto = {
  publicId: string | null;
  stateCode: string;
  stateName: string;
  configured: boolean;
  chargePaise: number | null;
  freeOverPaise: number | null;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

export type AdminShippingSummary = {
  totalStates: number;
  configuredCount: number;
  activeCount: number;
  inactiveCount: number;
  unconfiguredCount: number;
};

export type AdminShippingListResult = {
  items: AdminShippingRuleDto[];
  summary: AdminShippingSummary;
};

export type AdminActorContext = {
  adminPublicId: string;
  ip?: string | null;
};

export type UpsertShippingRuleInput = {
  chargePaise: number;
  freeOverPaise?: number | null;
  estimatedDaysMin?: number | null;
  estimatedDaysMax?: number | null;
  isActive?: boolean;
};

export type PatchShippingRuleInput = {
  chargePaise?: number;
  freeOverPaise?: number | null;
  estimatedDaysMin?: number | null;
  estimatedDaysMax?: number | null;
  isActive?: boolean;
};

function toDto(
  stateCode: string,
  stateName: string,
  row: typeof shippingRules.$inferSelect | undefined,
): AdminShippingRuleDto {
  if (!row) {
    return {
      publicId: null,
      stateCode,
      stateName,
      configured: false,
      chargePaise: null,
      freeOverPaise: null,
      estimatedDaysMin: null,
      estimatedDaysMax: null,
      isActive: false,
      createdAt: null,
      updatedAt: null,
    };
  }

  return {
    publicId: row.publicId,
    stateCode: row.stateCode,
    stateName,
    configured: true,
    chargePaise: row.chargePaise,
    freeOverPaise: row.freeOverPaise,
    estimatedDaysMin: row.estimatedDaysMin,
    estimatedDaysMax: row.estimatedDaysMax,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function assertValidStateCode(rawCode: string): { stateCode: string; stateName: string } {
  const stateCode = rawCode.trim().toUpperCase();
  const stateName = getStateName(stateCode);
  if (!stateName) {
    throw new ValidationError("Please select a valid Indian state or union territory.");
  }
  return { stateCode, stateName };
}

function assertValidChargeAndDays(
  chargePaise: number,
  freeOverPaise: number | null,
  estimatedDaysMin: number | null,
  estimatedDaysMax: number | null,
): void {
  if (!Number.isInteger(chargePaise) || chargePaise < 0) {
    throw new ValidationError("Shipping charge must be a non-negative integer in paise.");
  }
  if (freeOverPaise !== null && (!Number.isInteger(freeOverPaise) || freeOverPaise < 0)) {
    throw new ValidationError("Free shipping threshold must be a non-negative integer in paise.");
  }
  if (estimatedDaysMin !== null && (!Number.isInteger(estimatedDaysMin) || estimatedDaysMin < 1)) {
    throw new ValidationError("Minimum delivery days must be a positive integer.");
  }
  if (estimatedDaysMax !== null && (!Number.isInteger(estimatedDaysMax) || estimatedDaysMax < 1)) {
    throw new ValidationError("Maximum delivery days must be a positive integer.");
  }
  if (estimatedDaysMin !== null && estimatedDaysMax !== null && estimatedDaysMin > estimatedDaysMax) {
    throw new ValidationError("Minimum delivery days cannot exceed maximum delivery days.");
  }
}

export async function listAdminShippingRules(
  query: { q?: string; status?: AdminShippingStatusFilter } = {},
  db: DbExecutor = getDb(),
): Promise<AdminShippingListResult> {
  const rows = await db.select().from(shippingRules);
  const byCode = new Map<string, typeof shippingRules.$inferSelect>();
  for (const row of rows) {
    byCode.set(row.stateCode.toUpperCase(), row);
  }

  const allItems = INDIA_STATES.map(([code, name]) => toDto(code, name, byCode.get(code)));

  let configuredCount = 0;
  let activeCount = 0;
  let inactiveCount = 0;
  let unconfiguredCount = 0;

  for (const item of allItems) {
    if (!item.configured) {
      unconfiguredCount += 1;
    } else {
      configuredCount += 1;
      if (item.isActive) {
        activeCount += 1;
      } else {
        inactiveCount += 1;
      }
    }
  }

  const search = query.q?.trim().toLowerCase() ?? "";
  const status = query.status ?? "all";

  const items = allItems.filter((item) => {
    if (status === "active" && !(item.configured && item.isActive)) return false;
    if (status === "inactive" && !(item.configured && !item.isActive)) return false;
    if (status === "unconfigured" && item.configured) return false;

    if (search) {
      const matchesName = item.stateName.toLowerCase().includes(search);
      const matchesCode = item.stateCode.toLowerCase().includes(search);
      if (!matchesName && !matchesCode) return false;
    }

    return true;
  });

  return {
    items,
    summary: {
      totalStates: allItems.length,
      configuredCount,
      activeCount,
      inactiveCount,
      unconfiguredCount,
    },
  };
}

export async function upsertAdminShippingRule(
  rawStateCode: string,
  input: UpsertShippingRuleInput,
  actor: AdminActorContext,
  db: FazccoDb = getDb(),
): Promise<AdminShippingRuleDto> {
  const { stateCode, stateName } = assertValidStateCode(rawStateCode);
  const chargePaise = input.chargePaise;
  const freeOverPaise = input.freeOverPaise ?? null;
  const estimatedDaysMin = input.estimatedDaysMin ?? null;
  const estimatedDaysMax = input.estimatedDaysMax ?? null;
  const isActive = input.isActive ?? true;

  assertValidChargeAndDays(chargePaise, freeOverPaise, estimatedDaysMin, estimatedDaysMax);

  return withTransaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(shippingRules)
      .where(eq(shippingRules.stateCode, stateCode))
      .limit(1);
    const existing = existingRows[0];
    const now = new Date();

    if (existing) {
      await tx
        .update(shippingRules)
        .set({
          stateName,
          chargePaise,
          freeOverPaise,
          estimatedDaysMin,
          estimatedDaysMax,
          isActive,
          updatedAt: now,
        })
        .where(eq(shippingRules.id, existing.id));

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "shipping_rule.updated",
        entityType: "shipping_rule",
        entityId: existing.publicId,
        ip: actor.ip,
        metadata: {
          stateCode,
          stateName,
          before: {
            chargePaise: existing.chargePaise,
            freeOverPaise: existing.freeOverPaise,
            estimatedDaysMin: existing.estimatedDaysMin,
            estimatedDaysMax: existing.estimatedDaysMax,
            isActive: existing.isActive,
          },
          after: {
            chargePaise,
            freeOverPaise,
            estimatedDaysMin,
            estimatedDaysMax,
            isActive,
          },
        },
      });
    } else {
      const publicId = ulid(now.getTime());
      await tx.insert(shippingRules).values({
        publicId,
        stateCode,
        stateName,
        chargePaise,
        freeOverPaise,
        estimatedDaysMin,
        estimatedDaysMax,
        isActive,
        createdAt: now,
        updatedAt: now,
      });

      await recordAdminAuditLogInTx(tx, {
        adminPublicId: actor.adminPublicId,
        action: "shipping_rule.created",
        entityType: "shipping_rule",
        entityId: publicId,
        ip: actor.ip,
        metadata: {
          stateCode,
          stateName,
          after: {
            chargePaise,
            freeOverPaise,
            estimatedDaysMin,
            estimatedDaysMax,
            isActive,
          },
        },
      });
    }

    const updatedRows = await tx
      .select()
      .from(shippingRules)
      .where(eq(shippingRules.stateCode, stateCode))
      .limit(1);

    return toDto(stateCode, stateName, updatedRows[0]);
  }, db);
}

export async function patchAdminShippingRule(
  rawStateCode: string,
  input: PatchShippingRuleInput,
  actor: AdminActorContext,
  db: FazccoDb = getDb(),
): Promise<AdminShippingRuleDto> {
  const { stateCode, stateName } = assertValidStateCode(rawStateCode);

  return withTransaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(shippingRules)
      .where(eq(shippingRules.stateCode, stateCode))
      .limit(1);
    const existing = existingRows[0];

    if (!existing) {
      throw new NotFoundError(`Shipping rule for ${stateName} is not configured yet.`);
    }

    const chargePaise = input.chargePaise !== undefined ? input.chargePaise : existing.chargePaise;
    const freeOverPaise = input.freeOverPaise !== undefined ? input.freeOverPaise : existing.freeOverPaise;
    const estimatedDaysMin =
      input.estimatedDaysMin !== undefined ? input.estimatedDaysMin : existing.estimatedDaysMin;
    const estimatedDaysMax =
      input.estimatedDaysMax !== undefined ? input.estimatedDaysMax : existing.estimatedDaysMax;
    const isActive = input.isActive !== undefined ? input.isActive : existing.isActive;

    assertValidChargeAndDays(chargePaise, freeOverPaise, estimatedDaysMin, estimatedDaysMax);

    const now = new Date();
    await tx
      .update(shippingRules)
      .set({
        stateName,
        chargePaise,
        freeOverPaise,
        estimatedDaysMin,
        estimatedDaysMax,
        isActive,
        updatedAt: now,
      })
      .where(eq(shippingRules.id, existing.id));

    const onlyStatusChanged =
      input.isActive !== undefined &&
      input.isActive !== existing.isActive &&
      input.chargePaise === undefined &&
      input.freeOverPaise === undefined &&
      input.estimatedDaysMin === undefined &&
      input.estimatedDaysMax === undefined;

    const action = onlyStatusChanged
      ? isActive
        ? "shipping_rule.activated"
        : "shipping_rule.deactivated"
      : "shipping_rule.updated";

    await recordAdminAuditLogInTx(tx, {
      adminPublicId: actor.adminPublicId,
      action,
      entityType: "shipping_rule",
      entityId: existing.publicId,
      ip: actor.ip,
      metadata: {
        stateCode,
        stateName,
        before: {
          chargePaise: existing.chargePaise,
          freeOverPaise: existing.freeOverPaise,
          estimatedDaysMin: existing.estimatedDaysMin,
          estimatedDaysMax: existing.estimatedDaysMax,
          isActive: existing.isActive,
        },
        after: {
          chargePaise,
          freeOverPaise,
          estimatedDaysMin,
          estimatedDaysMax,
          isActive,
        },
      },
    });

    const updatedRows = await tx
      .select()
      .from(shippingRules)
      .where(eq(shippingRules.stateCode, stateCode))
      .limit(1);

    return toDto(stateCode, stateName, updatedRows[0]);
  }, db);
}
