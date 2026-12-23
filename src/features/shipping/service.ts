import { eq } from "drizzle-orm";
import { INDIA_STATES } from "@/config/india-states";
import { getDb, type DbExecutor } from "@/lib/db";
import { shippingRules } from "@/lib/db/schema";
import { ValidationError } from "@/lib/errors";

export type ShippingRuleInput = {
  stateCode: string;
  stateName: string;
  chargePaise: number;
  freeOverPaise: number | null;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  isActive: boolean;
};

export type ShippingQuote = {
  provider: string;
  stateCode: string;
  stateName: string;
  chargePaise: number;
  freeShippingApplied: boolean;
  freeOverPaise: number | null;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
};

export interface ShippingProvider {
  readonly name: string;
  calculate(params: { stateCode: string; subtotalAfterDiscountPaise: number; pincode?: string }, db?: DbExecutor): Promise<ShippingQuote>;
}

const STATE_NAME_BY_CODE = new Map<string, string>(INDIA_STATES);

export function getStateName(stateCode: string): string | null {
  return STATE_NAME_BY_CODE.get(stateCode.toUpperCase()) ?? null;
}

/** Pure, deterministic state shipping calculation (unit-testable without DB). */
export function evaluateShippingRule(rule: ShippingRuleInput, subtotalAfterDiscountPaise: number): ShippingQuote {
  if (!rule.isActive) {
    throw new ValidationError(`Delivery is currently unavailable for ${rule.stateName}.`);
  }
  const safeSubtotal = Math.max(0, Math.floor(subtotalAfterDiscountPaise));
  const qualifiesForFree = rule.freeOverPaise !== null && safeSubtotal >= rule.freeOverPaise;

  return {
    provider: "manual_state_rules",
    stateCode: rule.stateCode,
    stateName: rule.stateName,
    chargePaise: qualifiesForFree ? 0 : rule.chargePaise,
    freeShippingApplied: qualifiesForFree,
    freeOverPaise: rule.freeOverPaise,
    estimatedDaysMin: rule.estimatedDaysMin,
    estimatedDaysMax: rule.estimatedDaysMax,
  };
}

/**
 * Default modular shipping provider backed by `shipping_rules`.
 * Supports state-wise charges and free-shipping thresholds; Shiprocket can implement
 * `ShippingProvider` later without modifying checkout or order logic.
 */
export class ManualStateShippingProvider implements ShippingProvider {
  readonly name = "manual_state_rules";

  async calculate(params: { stateCode: string; subtotalAfterDiscountPaise: number }, db: DbExecutor = getDb()): Promise<ShippingQuote> {
    const code = params.stateCode.trim().toUpperCase();
    if (!STATE_NAME_BY_CODE.has(code)) {
      throw new ValidationError("Please select a valid Indian delivery state.");
    }

    const rows = await db.select().from(shippingRules).where(eq(shippingRules.stateCode, code)).limit(1);
    const rule = rows[0];
    if (!rule) {
      throw new ValidationError(`Shipping is not yet configured for ${STATE_NAME_BY_CODE.get(code)}.`);
    }

    return evaluateShippingRule(
      {
        stateCode: rule.stateCode,
        stateName: rule.stateName,
        chargePaise: rule.chargePaise,
        freeOverPaise: rule.freeOverPaise,
        estimatedDaysMin: rule.estimatedDaysMin,
        estimatedDaysMax: rule.estimatedDaysMax,
        isActive: rule.isActive,
      },
      params.subtotalAfterDiscountPaise,
    );
  }
}

const defaultShippingProvider: ShippingProvider = new ManualStateShippingProvider();

export async function calculateShipping(
  params: { stateCode: string; subtotalAfterDiscountPaise: number; pincode?: string },
  db: DbExecutor = getDb(),
  provider: ShippingProvider = defaultShippingProvider,
): Promise<ShippingQuote> {
  return provider.calculate(params, db);
}
