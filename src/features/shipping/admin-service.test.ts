import { beforeEach, describe, expect, it, vi } from "vitest";
import { INDIA_STATES } from "@/config/india-states";
import { NotFoundError, ValidationError } from "@/lib/errors";

const mockRecordAdminAuditLogInTx = vi.fn();

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLogInTx: (...args: unknown[]) => mockRecordAdminAuditLogInTx(...args),
}));

import {
  listAdminShippingRules,
  patchAdminShippingRule,
  upsertAdminShippingRule,
} from "./admin-service";

type Row = {
  id: number;
  publicId: string;
  stateCode: string;
  stateName: string;
  chargePaise: number;
  freeOverPaise: number | null;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  isActive: boolean;
  conditionsJson: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function extractStateCodeFromCondition(cond: unknown): string | null {
  if (!cond || typeof cond !== "object") return null;
  const chunks = (cond as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) return null;
  for (const chunk of chunks) {
    if (chunk && typeof chunk === "object" && "value" in chunk) {
      const val = (chunk as { value: unknown }).value;
      if (typeof val === "string" && INDIA_STATES.some(([code]) => code === val)) {
        return val;
      }
    }
  }
  return null;
}

function createMockDb(initialRows: Row[] = []) {
  const rows = [...initialRows];
  let nextId = rows.length + 1;

  const makeSelectChain = (rowsToReturn: () => Row[]) => ({
    from: () => {
      const result = rowsToReturn();
      const promise = Promise.resolve(result) as Promise<Row[]> & {
        where: () => { limit: () => Promise<Row[]> };
      };
      promise.where = () => ({
        limit: async () => rowsToReturn().slice(0, 1),
      });
      return promise;
    },
  });

  const db = {
    select: () => makeSelectChain(() => rows),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      let currentTargetCode: string | null = null;

      const tx = {
        select: () => ({
          from: () => ({
            where: (cond: unknown) => ({
              limit: async () => {
                const code = extractStateCodeFromCondition(cond) ?? currentTargetCode;
                if (!code) return [];
                return rows
                  .filter((r) => r.stateCode === code)
                  .slice(0, 1)
                  .map((r) => ({ ...r }));
              },
            }),
          }),
        }),
        insert: () => ({
          values: async (vals: Omit<Row, "id" | "conditionsJson">) => {
            currentTargetCode = vals.stateCode;
            rows.push({
              id: nextId++,
              conditionsJson: null,
              ...vals,
            });
          },
        }),
        update: () => ({
          set: (vals: Partial<Row>) => ({
            where: async () => {
              const target = rows.find((r) => r.stateName === vals.stateName);
              if (target) {
                Object.assign(target, vals);
                currentTargetCode = target.stateCode;
              }
            },
          }),
        }),
      };

      return fn(tx);
    },
  };

  return { db: db as never, rows };
}

describe("admin shipping service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists all Indian states and UTs merged with configured shipping rules and filters correctly", async () => {
    const now = new Date("2026-12-26T09:00:00.000Z");
    const { db } = createMockDb([
      {
        id: 1,
        publicId: "01KL",
        stateCode: "KL",
        stateName: "Kerala",
        chargePaise: 6000,
        freeOverPaise: 99900,
        estimatedDaysMin: 2,
        estimatedDaysMax: 4,
        isActive: true,
        conditionsJson: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 2,
        publicId: "01DL",
        stateCode: "DL",
        stateName: "Delhi",
        chargePaise: 9000,
        freeOverPaise: null,
        estimatedDaysMin: 4,
        estimatedDaysMax: 6,
        isActive: false,
        conditionsJson: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const all = await listAdminShippingRules({}, db);
    expect(all.items).toHaveLength(INDIA_STATES.length);
    expect(all.summary).toEqual({
      totalStates: INDIA_STATES.length,
      configuredCount: 2,
      activeCount: 1,
      inactiveCount: 1,
      unconfiguredCount: INDIA_STATES.length - 2,
    });

    const activeOnly = await listAdminShippingRules({ status: "active" }, db);
    expect(activeOnly.items.map((i) => i.stateCode)).toEqual(["KL"]);

    const inactiveOnly = await listAdminShippingRules({ status: "inactive" }, db);
    expect(inactiveOnly.items.map((i) => i.stateCode)).toEqual(["DL"]);

    const searchKl = await listAdminShippingRules({ q: "kerala" }, db);
    expect(searchKl.items.map((i) => i.stateCode)).toEqual(["KL"]);
  });

  it("upserts new and existing shipping rules in integer paise and records audit logs", async () => {
    const { db } = createMockDb();

    const created = await upsertAdminShippingRule(
      "kl",
      { chargePaise: 6000, freeOverPaise: 99900, estimatedDaysMin: 2, estimatedDaysMax: 4, isActive: true },
      { adminPublicId: "01ADMIN", ip: "127.0.0.1" },
      db,
    );

    expect(created.stateCode).toBe("KL");
    expect(created.stateName).toBe("Kerala");
    expect(created.chargePaise).toBe(6000);
    expect(created.configured).toBe(true);
    expect(mockRecordAdminAuditLogInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        adminPublicId: "01ADMIN",
        action: "shipping_rule.created",
        entityType: "shipping_rule",
      }),
    );

    const updated = await upsertAdminShippingRule(
      "KL",
      { chargePaise: 7500, freeOverPaise: null, estimatedDaysMin: 3, estimatedDaysMax: 5, isActive: true },
      { adminPublicId: "01ADMIN", ip: "127.0.0.1" },
      db,
    );

    expect(updated.chargePaise).toBe(7500);
    expect(updated.freeOverPaise).toBeNull();
    expect(mockRecordAdminAuditLogInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: "shipping_rule.updated",
      }),
    );
  });

  it("rejects invalid charges, invalid day ranges, and unconfigured patch targets", async () => {
    const { db } = createMockDb();

    await expect(
      upsertAdminShippingRule("KL", { chargePaise: -1 }, { adminPublicId: "01ADMIN" }, db),
    ).rejects.toThrow(ValidationError);

    await expect(
      upsertAdminShippingRule(
        "KL",
        { chargePaise: 5000, estimatedDaysMin: 5, estimatedDaysMax: 2 },
        { adminPublicId: "01ADMIN" },
        db,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      patchAdminShippingRule("GA", { isActive: false }, { adminPublicId: "01ADMIN" }, db),
    ).rejects.toThrow(NotFoundError);
  });

  it("activates and deactivates configured rules with specific audit actions", async () => {
    const now = new Date("2026-12-26T09:00:00.000Z");
    const { db } = createMockDb([
      {
        id: 1,
        publicId: "01KL",
        stateCode: "KL",
        stateName: "Kerala",
        chargePaise: 6000,
        freeOverPaise: 99900,
        estimatedDaysMin: 2,
        estimatedDaysMax: 4,
        isActive: true,
        conditionsJson: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const deactivated = await patchAdminShippingRule(
      "KL",
      { isActive: false },
      { adminPublicId: "01ADMIN" },
      db,
    );
    expect(deactivated.isActive).toBe(false);
    expect(mockRecordAdminAuditLogInTx).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "shipping_rule.deactivated" }),
    );

    const activated = await patchAdminShippingRule(
      "KL",
      { isActive: true },
      { adminPublicId: "01ADMIN" },
      db,
    );
    expect(activated.isActive).toBe(true);
    expect(mockRecordAdminAuditLogInTx).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "shipping_rule.activated" }),
    );
  });
});
