import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import { evaluateShippingRule } from "./service";

const klRule = {
  stateCode: "KL",
  stateName: "Kerala",
  chargePaise: 6000,
  freeOverPaise: 99900,
  estimatedDaysMin: 2,
  estimatedDaysMax: 4,
  isActive: true,
};

describe("state shipping rule evaluation", () => {
  it("applies state shipping charge below free-shipping threshold", () => {
    const q = evaluateShippingRule(klRule, 50000);
    expect(q.chargePaise).toBe(6000);
    expect(q.freeShippingApplied).toBe(false);
  });

  it("waives shipping at and above free-shipping threshold", () => {
    const q = evaluateShippingRule(klRule, 99900);
    expect(q.chargePaise).toBe(0);
    expect(q.freeShippingApplied).toBe(true);
  });

  it("rejects inactive states", () => {
    expect(() => evaluateShippingRule({ ...klRule, isActive: false }, 50000)).toThrow(ValidationError);
  });
});
