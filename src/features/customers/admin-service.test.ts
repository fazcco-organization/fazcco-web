import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { addresses, customerSessions, orderAddresses, orders, users } from "@/lib/db/schema";

const mockRevokeAllCustomerSessions = vi.fn();
const mockRecordAdminAuditLogInTx = vi.fn();

vi.mock("@/lib/auth/customer-auth", () => ({
  revokeAllCustomerSessions: (...args: unknown[]) => mockRevokeAllCustomerSessions(...args),
}));

vi.mock("@/features/admin/audit", () => ({
  recordAdminAuditLogInTx: (...args: unknown[]) => mockRecordAdminAuditLogInTx(...args),
}));

import {
  computeGuestCustomerId,
  computeRegisteredCustomerId,
  getAdminCustomerDetail,
  listAdminCustomers,
  parseAdminCustomerIdentifier,
  setAdminCustomerStatus,
} from "./admin-service";
import type { FazccoDb } from "@/lib/db";

const REG_ULID_1 = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const REG_ULID_2 = "01ARZ3NDEKTSV4RRFFQ69G5FAW";

describe("admin customers identifier helpers", () => {
  it("produces opaque URL-safe HMAC guest IDs without raw or base64 email", () => {
    const email = "Guest.User@Example.COM";
    const id1 = computeGuestCustomerId(email);
    const id2 = computeGuestCustomerId("  guest.user@example.com ");
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^gst_[A-Za-z0-9_-]{43}$/);
    expect(id1.toLowerCase()).not.toContain("guest.user");
    expect(id1).not.toContain(Buffer.from("guest.user@example.com").toString("base64url"));
    expect(parseAdminCustomerIdentifier(id1)).toEqual({ kind: "guest", hmacId: id1 });
  });

  it("parses registered ULIDs and rejects malformed identifiers", () => {
    const regId = computeRegisteredCustomerId(REG_ULID_1);
    expect(parseAdminCustomerIdentifier(regId)).toEqual({ kind: "registered", publicId: REG_ULID_1 });
    expect(() => parseAdminCustomerIdentifier("guest@example.com")).toThrow(ValidationError);
    expect(() => parseAdminCustomerIdentifier("reg_invalid")).toThrow(ValidationError);
  });
});

describe("listAdminCustomers", () => {
  type RegSeed = {
    publicId: string;
    name: string;
    email: string;
    phone: string | null;
    isActive: boolean;
    emailVerifiedAt: Date | null;
    createdAt: Date;
    totalOrders: number;
    lifetimeSpentPaise: number;
  };
  type GuestSeed = {
    email: string;
    latestName: string;
    latestPhone: string | null;
    firstOrderAt: Date;
    totalOrders: number;
    lifetimeSpentPaise: number;
  };

  function flattenSqlChunks(node: unknown, out: { text: string; params: unknown[] } = { text: "", params: [] }) {
    if (node === null || node === undefined) return out;
    if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") {
      out.params.push(node);
      return out;
    }
    if (Array.isArray(node)) {
      for (const item of node) flattenSqlChunks(item, out);
      return out;
    }
    if (typeof node === "object") {
      const obj = node as Record<string, unknown>;
      if (Array.isArray(obj.value)) {
        out.text += obj.value.join(" ");
      }
      if (Array.isArray(obj.queryChunks)) {
        for (const chunk of obj.queryChunks) flattenSqlChunks(chunk, out);
      }
    }
    return out;
  }

  function createSqlListMockDb(opts: { regRows?: RegSeed[]; guestRows?: GuestSeed[] }) {
    const regRows = opts.regRows ?? [];
    const guestRows = opts.guestRows ?? [];
    const executedSql: { text: string; params: unknown[] }[] = [];

    const db = {
      select: vi.fn((projection?: Record<string, unknown>) => {
        const isCountOnly = Boolean(projection && "count" in projection && Object.keys(projection).length === 1);
        return {
          from: vi.fn((table: unknown) => {
            if (isCountOnly && table === users) {
              return Promise.resolve([{ count: regRows.length }]);
            }
            if (isCountOnly && table === orders) {
              return {
                where: vi.fn(async () => [{ count: guestRows.length }]),
              };
            }
            return Promise.resolve([]);
          }),
        };
      }),
      execute: vi.fn(async (query: unknown) => {
        const flat = flattenSqlChunks(query);
        executedSql.push(flat);
        const sqlText = flat.text;

        const filterReg = () => {
          let list = [...regRows];
          if (sqlText.includes("= true")) list = list.filter((r) => r.isActive);
          else if (sqlText.includes("= false")) list = list.filter((r) => !r.isActive);

          const likeParam = flat.params.find((p): p is string => typeof p === "string" && p.startsWith("%") && p.endsWith("%"));
          if (likeParam) {
            const term = likeParam.slice(1, -1).toLowerCase();
            list = list.filter(
              (r) =>
                r.name.toLowerCase().includes(term) ||
                r.email.toLowerCase().includes(term) ||
                (r.phone ?? "").toLowerCase().includes(term),
            );
          }
          return list;
        };

        const filterGuest = () => {
          let list = [...guestRows];
          const likeParam = flat.params.find((p): p is string => typeof p === "string" && p.startsWith("%") && p.endsWith("%"));
          if (likeParam) {
            const term = likeParam.slice(1, -1).toLowerCase();
            list = list.filter(
              (g) =>
                g.latestName.toLowerCase().includes(term) ||
                g.email.toLowerCase().includes(term) ||
                (g.latestPhone ?? "").toLowerCase().includes(term),
            );
          }
          return list;
        };

        if (sqlText.includes("SELECT COUNT(*) AS count FROM") && sqlText.includes("filtered_guests")) {
          return [[{ count: filterGuest().length }], []];
        }
        if (sqlText.includes("SELECT COUNT(*) AS count FROM")) {
          return [[{ count: filterReg().length }], []];
        }

        const includeReg = sqlText.includes("'registered' AS customerType");
        const includeGuest = sqlText.includes("'guest' AS customerType");

        const combined = [
          ...(includeReg
            ? filterReg().map((r) => ({
                customerType: "registered" as const,
                publicId: r.publicId,
                name: r.name,
                email: r.email,
                phone: r.phone,
                isActive: r.isActive ? 1 : 0,
                emailVerified: r.emailVerifiedAt ? 1 : 0,
                dateAt: r.createdAt,
                totalOrders: r.totalOrders,
                lifetimeSpentPaise: r.lifetimeSpentPaise,
              }))
            : []),
          ...(includeGuest
            ? filterGuest().map((g) => ({
                customerType: "guest" as const,
                publicId: null,
                name: g.latestName,
                email: g.email,
                phone: g.latestPhone,
                isActive: 0,
                emailVerified: 0,
                dateAt: g.firstOrderAt,
                totalOrders: g.totalOrders,
                lifetimeSpentPaise: g.lifetimeSpentPaise,
              }))
            : []),
        ];

        combined.sort((a, b) => {
          if (sqlText.includes("lifetimeSpentPaise DESC")) {
            return (
              b.lifetimeSpentPaise - a.lifetimeSpentPaise ||
              b.totalOrders - a.totalOrders ||
              b.dateAt.getTime() - a.dateAt.getTime() ||
              a.email.localeCompare(b.email) ||
              a.customerType.localeCompare(b.customerType)
            );
          }
          if (sqlText.includes("totalOrders DESC")) {
            return (
              b.totalOrders - a.totalOrders ||
              b.lifetimeSpentPaise - a.lifetimeSpentPaise ||
              b.dateAt.getTime() - a.dateAt.getTime() ||
              a.email.localeCompare(b.email) ||
              a.customerType.localeCompare(b.customerType)
            );
          }
          if (sqlText.includes("dateAt ASC")) {
            return (
              a.dateAt.getTime() - b.dateAt.getTime() ||
              a.email.localeCompare(b.email) ||
              a.customerType.localeCompare(b.customerType)
            );
          }
          return (
            b.dateAt.getTime() - a.dateAt.getTime() ||
            a.email.localeCompare(b.email) ||
            a.customerType.localeCompare(b.customerType)
          );
        });

        const numericParams = flat.params.filter((p): p is number => typeof p === "number");
        const limit = numericParams[numericParams.length - 2] ?? 20;
        const offset = numericParams[numericParams.length - 1] ?? 0;

        return [combined.slice(offset, offset + limit), []];
      }),
    };

    return { db: db as unknown as FazccoDb, executedSql };
  }

  it("uses SQL UNION ALL + LIMIT/OFFSET and keeps matching registered & guest emails separate", async () => {
    const sharedEmail = "asha@example.com";
    const { db, executedSql } = createSqlListMockDb({
      regRows: [
        {
          publicId: REG_ULID_1,
          name: "Asha Nair",
          email: sharedEmail,
          phone: "9876543210",
          isActive: true,
          emailVerifiedAt: new Date("2026-12-01T10:00:00Z"),
          createdAt: new Date("2026-12-01T10:00:00Z"),
          totalOrders: 2,
          lifetimeSpentPaise: 250000,
        },
        {
          publicId: REG_ULID_2,
          name: "Vikram Rao",
          email: "vikram@example.com",
          phone: null,
          isActive: false,
          emailVerifiedAt: null,
          createdAt: new Date("2026-12-05T10:00:00Z"),
          totalOrders: 0,
          lifetimeSpentPaise: 0,
        },
      ],
      guestRows: [
        {
          email: sharedEmail,
          latestName: "Asha Guest",
          latestPhone: "9876543210",
          firstOrderAt: new Date("2026-11-15T10:00:00Z"),
          totalOrders: 1,
          lifetimeSpentPaise: 95000,
        },
        {
          email: "meera@example.com",
          latestName: "Meera Menon",
          latestPhone: "9123456789",
          firstOrderAt: new Date("2026-12-10T10:00:00Z"),
          totalOrders: 3,
          lifetimeSpentPaise: 420000,
        },
      ],
    });

    const result = await listAdminCustomers({ sort: "spent_desc", page: 1, pageSize: 10 }, db);

    expect(result.summary).toEqual({
      totalCustomers: 4,
      registeredCustomers: 2,
      guestCustomers: 2,
    });
    expect(result.total).toBe(4);
    expect(result.items.map((i) => [i.customerType, i.name, i.lifetimeSpentPaise, i.accountStatus])).toEqual([
      ["guest", "Meera Menon", 420000, "not_applicable"],
      ["registered", "Asha Nair", 250000, "active"],
      ["guest", "Asha Guest", 95000, "not_applicable"],
      ["registered", "Vikram Rao", 0, "inactive"],
    ]);

    const pageQuery = executedSql.find((q) => q.text.includes("LIMIT") && q.text.includes("OFFSET"));
    expect(pageQuery).toBeDefined();
    expect(pageQuery!.text).toContain("UNION ALL");
    expect(pageQuery!.params.slice(-2)).toEqual([10, 0]);
  });

  it("filters by search query, customer type, status, clamps out-of-range pages, and handles empty results", async () => {
    const { db } = createSqlListMockDb({
      regRows: [
        {
          publicId: REG_ULID_1,
          name: "Asha Nair",
          email: "asha@example.com",
          phone: "9876543210",
          isActive: true,
          emailVerifiedAt: null,
          createdAt: new Date("2026-12-01T10:00:00Z"),
          totalOrders: 1,
          lifetimeSpentPaise: 100000,
        },
      ],
      guestRows: [
        {
          email: "kiran@example.com",
          latestName: "Kiran Das",
          latestPhone: "9998887776",
          firstOrderAt: new Date("2026-12-02T10:00:00Z"),
          totalOrders: 2,
          lifetimeSpentPaise: 150000,
        },
        {
          email: "rohan@example.com",
          latestName: "Rohan Roy",
          latestPhone: "9000011111",
          firstOrderAt: new Date("2026-12-03T10:00:00Z"),
          totalOrders: 1,
          lifetimeSpentPaise: 50000,
        },
      ],
    });

    const guestSearch = await listAdminCustomers({ type: "guest", q: "999888" }, db);
    expect(guestSearch.total).toBe(1);
    expect(guestSearch.items).toHaveLength(1);
    expect(guestSearch.items[0]!.name).toBe("Kiran Das");
    expect(guestSearch.items[0]!.id).toMatch(/^gst_/);

    const paged = await listAdminCustomers({ type: "guest", sort: "orders_desc", page: 2, pageSize: 1 }, db);
    expect(paged.total).toBe(2);
    expect(paged.totalPages).toBe(2);
    expect(paged.page).toBe(2);
    expect(paged.items).toHaveLength(1);
    expect(paged.items[0]!.name).toBe("Rohan Roy");

    // Out-of-range page clamps to totalPages
    const clamped = await listAdminCustomers({ type: "guest", sort: "orders_desc", page: 99, pageSize: 1 }, db);
    expect(clamped.page).toBe(2);
    expect(clamped.items).toHaveLength(1);

    const activeOnly = await listAdminCustomers({ status: "active" }, db);
    expect(activeOnly.total).toBe(1);
    expect(activeOnly.items.every((i) => i.customerType === "registered" && i.accountStatus === "active")).toBe(true);

    // Impossible filter (guest + active status) returns empty without hitting UNION
    const emptyCombo = await listAdminCustomers({ type: "guest", status: "active" }, db);
    expect(emptyCombo.total).toBe(0);
    expect(emptyCombo.items).toEqual([]);
    expect(emptyCombo.totalPages).toBe(1);

    const noMatch = await listAdminCustomers({ q: "nonexistent-xyz" }, db);
    expect(noMatch.total).toBe(0);
    expect(noMatch.items).toEqual([]);
  });
});

describe("getAdminCustomerDetail & setAdminCustomerStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns registered customer detail without sensitive auth fields", async () => {
    const db = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === users) {
            return {
              where: vi.fn(() => ({
                limit: vi.fn(async () => [
                  {
                    id: 7,
                    publicId: REG_ULID_1,
                    name: "Asha Nair",
                    email: "asha@example.com",
                    phone: "9876543210",
                    isActive: true,
                    emailVerifiedAt: new Date("2026-12-01T10:00:00Z"),
                    createdAt: new Date("2026-12-01T10:00:00Z"),
                  },
                ]),
              })),
            };
          }
          if (table === addresses) {
            return {
              where: vi.fn(() => ({
                orderBy: vi.fn(async () => [
                  {
                    publicId: "01ADDR1",
                    label: "Home",
                    fullName: "Asha Nair",
                    phone: "9876543210",
                    line1: "12 MG Road",
                    line2: null,
                    city: "Kochi",
                    district: "Ernakulam",
                    stateCode: "KL",
                    pincode: "682001",
                    isDefault: true,
                  },
                ]),
              })),
            };
          }
          if (table === orders) {
            return {
              where: vi.fn(() => ({
                orderBy: vi.fn(async () => [
                  {
                    id: 101,
                    orderNumber: "FZC-20261210-000101",
                    status: "delivered",
                    paymentStatus: "paid",
                    totalPaise: 150000,
                    currency: "INR",
                    createdAt: new Date("2026-12-10T10:00:00Z"),
                  },
                  {
                    id: 100,
                    orderNumber: "FZC-20261202-000100",
                    status: "cancelled",
                    paymentStatus: "paid",
                    totalPaise: 90000,
                    currency: "INR",
                    createdAt: new Date("2026-12-02T10:00:00Z"),
                  },
                ]),
              })),
            };
          }
          if (table === orderAddresses) {
            return {
              where: vi.fn(async () => []),
            };
          }
          return { where: vi.fn(async () => []) };
        }),
      })),
    } as unknown as FazccoDb;

    const detail = await getAdminCustomerDetail(computeRegisteredCustomerId(REG_ULID_1), db);
    expect(detail.customerType).toBe("registered");
    expect(detail.totalOrders).toBe(2);
    expect(detail.lifetimeSpentPaise).toBe(150000); // excludes cancelled order
    expect(detail.savedAddresses).toHaveLength(1);
    expect((detail as Record<string, unknown>).passwordHash).toBeUndefined();
    expect((detail as Record<string, unknown>).tokenHash).toBeUndefined();
  });

  it("resolves guest customer detail from opaque HMAC ID", async () => {
    const guestEmail = "guest@example.com";
    const guestId = computeGuestCustomerId(guestEmail);

    const db = {
      selectDistinct: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () => [{ guestEmail }]),
        })),
      })),
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === orders) {
            return {
              where: vi.fn(() => ({
                orderBy: vi.fn(async () => [
                  {
                    id: 202,
                    orderNumber: "FZC-20261212-000202",
                    guestPhone: "9888877777",
                    status: "shipped",
                    paymentStatus: "paid",
                    totalPaise: 120000,
                    currency: "INR",
                    createdAt: new Date("2026-12-12T10:00:00Z"),
                  },
                ]),
              })),
            };
          }
          if (table === orderAddresses) {
            return {
              where: vi.fn(async () => [
                {
                  id: 1,
                  orderId: 202,
                  kind: "shipping",
                  fullName: "Guest Buyer",
                  phone: "9888877777",
                  email: guestEmail,
                  line1: "45 Park St",
                  line2: null,
                  city: "Kolkata",
                  district: "Kolkata",
                  stateCode: "WB",
                  stateName: "West Bengal",
                  pincode: "700016",
                  createdAt: new Date("2026-12-12T10:00:00Z"),
                },
              ]),
            };
          }
          return { where: vi.fn(async () => []) };
        }),
      })),
    } as unknown as FazccoDb;

    const detail = await getAdminCustomerDetail(guestId, db);
    expect(detail.id).toBe(guestId);
    expect(detail.customerType).toBe("guest");
    expect(detail.name).toBe("Guest Buyer");
    expect(detail.accountStatus).toBe("not_applicable");
    expect(detail.lifetimeSpentPaise).toBe(120000);
    expect(detail.recentShippingAddresses).toHaveLength(1);
  });

  it("rejects guest customer deactivation and throws NotFoundError for unknown guest", async () => {
    const guestId = computeGuestCustomerId("nobody@example.com");
    await expect(
      setAdminCustomerStatus(guestId, { isActive: false }, { adminPublicId: "01ADMIN" }, {} as FazccoDb),
    ).rejects.toThrow(ValidationError);

    const emptyGuestDb = {
      selectDistinct: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () => []),
        })),
      })),
    } as unknown as FazccoDb;
    await expect(getAdminCustomerDetail(guestId, emptyGuestDb)).rejects.toThrow(NotFoundError);
  });

  it("deactivates user, revokes sessions, logs audit, and handles idempotent repeats", async () => {
    let currentIsActive = true;
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === users) {
            return {
              where: vi.fn(() => ({
                limit: vi.fn(async () => [{ id: 7, publicId: REG_ULID_1, isActive: currentIsActive }]),
              })),
            };
          }
          if (table === customerSessions) {
            return {
              where: vi.fn(async () => [{ count: 2 }]),
            };
          }
          return { where: vi.fn(async () => []) };
        }),
      })),
      update: vi.fn(() => ({
        set: vi.fn((vals: { isActive?: boolean }) => ({
          where: vi.fn(async () => {
            if (typeof vals.isActive === "boolean") currentIsActive = vals.isActive;
          }),
        })),
      })),
    };

    const db = {
      transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === users) {
            return {
              where: vi.fn(() => ({
                limit: vi.fn(async () => [
                  {
                    id: 7,
                    publicId: REG_ULID_1,
                    name: "Asha Nair",
                    email: "asha@example.com",
                    phone: null,
                    isActive: currentIsActive,
                    emailVerifiedAt: null,
                    createdAt: new Date("2026-12-01T10:00:00Z"),
                  },
                ]),
              })),
            };
          }
          if (table === addresses || table === orders) {
            return {
              where: vi.fn(() => ({
                orderBy: vi.fn(async () => []),
              })),
            };
          }
          return { where: vi.fn(async () => []) };
        }),
      })),
    } as unknown as FazccoDb;

    const regId = computeRegisteredCustomerId(REG_ULID_1);

    // 1. Deactivate
    const res1 = await setAdminCustomerStatus(
      regId,
      { isActive: false, reason: "Abuse report" },
      { adminPublicId: "01ADMIN", ip: "127.0.0.1" },
      db,
    );
    expect(res1.changed).toBe(true);
    expect(res1.revokedSessions).toBe(2);
    expect(res1.customer.accountStatus).toBe("inactive");
    expect(mockRevokeAllCustomerSessions).toHaveBeenCalledWith(7, tx);
    expect(mockRecordAdminAuditLogInTx).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: "customer.deactivated",
        entityType: "customer",
        entityId: REG_ULID_1,
      }),
    );

    // 2. Idempotent repeat deactivate
    vi.clearAllMocks();
    const res2 = await setAdminCustomerStatus(
      regId,
      { isActive: false },
      { adminPublicId: "01ADMIN", ip: "127.0.0.1" },
      db,
    );
    expect(res2.changed).toBe(false);
    expect(res2.revokedSessions).toBe(0);
    expect(mockRevokeAllCustomerSessions).not.toHaveBeenCalled();
    expect(mockRecordAdminAuditLogInTx).not.toHaveBeenCalled();

    // 3. Reactivate
    const res3 = await setAdminCustomerStatus(
      regId,
      { isActive: true },
      { adminPublicId: "01ADMIN", ip: "127.0.0.1" },
      db,
    );
    expect(res3.changed).toBe(true);
    expect(res3.customer.accountStatus).toBe("active");
    expect(mockRevokeAllCustomerSessions).not.toHaveBeenCalled();
    expect(mockRecordAdminAuditLogInTx).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: "customer.reactivated",
        entityType: "customer",
        entityId: REG_ULID_1,
      }),
    );
  });
});
