import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, NotFoundError } from "@/lib/errors";

const mockRequireCustomer = vi.fn();
const mockUpdateCustomerProfile = vi.fn();
const mockListCustomerAddresses = vi.fn();
const mockCreateCustomerAddress = vi.fn();
const mockUpdateCustomerAddress = vi.fn();
const mockDeleteCustomerAddress = vi.fn();
const mockListCustomerOrders = vi.fn();
const mockGetCustomerOrderByNumber = vi.fn();
const mockCreatePendingOrder = vi.fn();
const mockResolveCartOwner = vi.fn();

vi.mock("@/lib/auth/customer-auth", () => ({
  requireCustomer: (...args: unknown[]) => mockRequireCustomer(...args),
  getCurrentCustomer: vi.fn(),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/features/customers/service", () => ({
  updateCustomerProfile: (...args: unknown[]) => mockUpdateCustomerProfile(...args),
  listCustomerAddresses: (...args: unknown[]) => mockListCustomerAddresses(...args),
  createCustomerAddress: (...args: unknown[]) => mockCreateCustomerAddress(...args),
  updateCustomerAddress: (...args: unknown[]) => mockUpdateCustomerAddress(...args),
  deleteCustomerAddress: (...args: unknown[]) => mockDeleteCustomerAddress(...args),
}));

vi.mock("@/features/orders/service", () => ({
  listCustomerOrders: (...args: unknown[]) => mockListCustomerOrders(...args),
  getCustomerOrderByNumber: (...args: unknown[]) => mockGetCustomerOrderByNumber(...args),
  createPendingOrder: (...args: unknown[]) => mockCreatePendingOrder(...args),
}));

vi.mock("@/features/cart/service", () => ({
  getAuthoritativeCart: vi.fn(),
}));

vi.mock("@/lib/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http")>("@/lib/http");
  return {
    ...actual,
    resolveCartOwner: (...args: unknown[]) => mockResolveCartOwner(...args),
  };
});

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => true,
  classifyDbError: () => "error",
}));

import { PATCH as profilePatch } from "./profile/route";
import { GET as addressesGet, POST as addressesPost } from "./addresses/route";
import { DELETE as addressDelete, PATCH as addressPatch } from "./addresses/[publicId]/route";
import { GET as ordersGet, POST as ordersPost } from "../orders/route";
import { GET as orderDetailGet } from "../orders/[orderNumber]/route";

const SAMPLE_CUSTOMER = {
  id: 42,
  publicId: "01CUSTOMERPUBLICID",
  email: "asha@example.com",
  name: "Asha Nair",
  phone: "9876543210",
  emailVerifiedAt: null,
};

function makeReq(method: string, url: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      origin: "https://fazcco.com",
      host: "fazcco.com",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("customer account & guest checkout API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated access to profile, addresses, and customer order routes with 401", async () => {
    mockRequireCustomer.mockRejectedValue(new AuthenticationError("Please sign in to continue."));

    expect((await profilePatch(makeReq("PATCH", "https://fazcco.com/api/account/profile", { name: "Asha" }))).status).toBe(401);
    expect((await addressesGet()).status).toBe(401);
    expect((await addressesPost(makeReq("POST", "https://fazcco.com/api/account/addresses", {}))).status).toBe(401);
    expect((await addressDelete(makeReq("DELETE", "https://fazcco.com/api/account/addresses/01ADDR"), { params: Promise.resolve({ publicId: "01ADDR" }) })).status).toBe(401);
    expect((await ordersGet()).status).toBe(401);
    expect((await orderDetailGet(new Request("https://fazcco.com/api/orders/FZC-1"), { params: Promise.resolve({ orderNumber: "FZC-1" }) })).status).toBe(401);
  });

  it("updates authenticated customer profile via PATCH /api/account/profile", async () => {
    mockRequireCustomer.mockResolvedValue(SAMPLE_CUSTOMER);
    mockUpdateCustomerProfile.mockResolvedValue({ ...SAMPLE_CUSTOMER, name: "Asha Menon", phone: "9988776655" });

    const res = await profilePatch(
      makeReq("PATCH", "https://fazcco.com/api/account/profile", { name: "Asha Menon", phone: "9988776655" }),
    );
    expect(res.status).toBe(200);
    expect(mockUpdateCustomerProfile).toHaveBeenCalledWith(42, { name: "Asha Menon", phone: "9988776655" });
    const json = await res.json();
    expect(json.customer.name).toBe("Asha Menon");
    expect(json.customer.id).toBeUndefined();
  });

  it("enforces customer ownership on addresses CRUD", async () => {
    mockRequireCustomer.mockResolvedValue(SAMPLE_CUSTOMER);
    mockListCustomerAddresses.mockResolvedValue([]);
    expect((await addressesGet()).status).toBe(200);
    expect(mockListCustomerAddresses).toHaveBeenCalledWith(42);

    const validAddr = {
      label: "Home",
      fullName: "Asha Nair",
      phone: "9876543210",
      line1: "12 MG Road",
      city: "Kochi",
      district: "Ernakulam",
      stateCode: "KL",
      pincode: "682001",
      isDefault: true,
    };
    mockCreateCustomerAddress.mockResolvedValue({ publicId: "01ADDR", ...validAddr, line2: null });
    const createRes = await addressesPost(makeReq("POST", "https://fazcco.com/api/account/addresses", validAddr));
    expect(createRes.status).toBe(201);
    expect(mockCreateCustomerAddress).toHaveBeenCalledWith(42, expect.objectContaining({ stateCode: "KL", pincode: "682001" }));

    mockUpdateCustomerAddress.mockRejectedValueOnce(new NotFoundError("Address not found."));
    const otherUserPatch = await addressPatch(makeReq("PATCH", "https://fazcco.com/api/account/addresses/01OTHER", validAddr), {
      params: Promise.resolve({ publicId: "01OTHER" }),
    });
    expect(otherUserPatch.status).toBe(404);

    mockDeleteCustomerAddress.mockRejectedValueOnce(new NotFoundError("Address not found."));
    const otherUserDelete = await addressDelete(makeReq("DELETE", "https://fazcco.com/api/account/addresses/01OTHER"), {
      params: Promise.resolve({ publicId: "01OTHER" }),
    });
    expect(otherUserDelete.status).toBe(404);
  });

  it("enforces customer ownership on order detail", async () => {
    mockRequireCustomer.mockResolvedValue(SAMPLE_CUSTOMER);
    mockGetCustomerOrderByNumber.mockRejectedValueOnce(new NotFoundError("Order not found."));

    const res = await orderDetailGet(new Request("https://fazcco.com/api/orders/FZC-OTHER"), {
      params: Promise.resolve({ orderNumber: "FZC-OTHER" }),
    });
    expect(res.status).toBe(404);
    expect(mockGetCustomerOrderByNumber).toHaveBeenCalledWith(42, "FZC-OTHER");
  });

  it("keeps guest checkout functional without customer registration", async () => {
    mockResolveCartOwner.mockResolvedValue({ owner: null, userId: null });
    mockCreatePendingOrder.mockResolvedValue({
      order: {
        publicId: "01ORDER",
        orderNumber: "FZC-20261226-GUEST1",
        status: "pending_payment",
        paymentStatus: "pending",
        currency: "INR",
        subtotalPaise: 44900,
        discountPaise: 0,
        shippingPaise: 0,
        taxPaise: 0,
        totalPaise: 44900,
        couponCode: null,
        reservationExpiresAt: null,
        createdAt: new Date(),
        items: [],
        shippingAddress: null,
        statusHistory: [],
      },
      trackingToken: "guest-track-secret",
      idempotentReplay: false,
    });

    const res = await ordersPost(
      makeReq("POST", "https://fazcco.com/api/orders", {
        items: [{ variantId: "01VAR", quantity: 1 }],
        shippingAddress: {
          fullName: "Guest Buyer",
          phone: "9876543210",
          email: "guest@example.com",
          line1: "44 Park Street",
          city: "Kolkata",
          district: "Kolkata",
          stateCode: "WB",
          pincode: "700016",
        },
      }),
    );

    expect(res.status).toBe(201);
    expect(mockCreatePendingOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: null,
        items: [{ variantId: "01VAR", quantity: 1 }],
      }),
    );
  });
});
