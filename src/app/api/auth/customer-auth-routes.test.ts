import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, ConflictError, RateLimitError, ValidationError } from "@/lib/errors";

const mockRegisterCustomer = vi.fn();
const mockLoginCustomer = vi.fn();
const mockGetCurrentCustomer = vi.fn();
const mockRevokeCustomerSession = vi.fn();
const mockResetPasswordWithToken = vi.fn();

const mockSetCustomerSessionCookie = vi.fn();
const mockGetCustomerSessionCookie = vi.fn();
const mockClearCustomerSessionCookie = vi.fn();
const mockGetGuestCartCookie = vi.fn();
const mockClearGuestCartCookie = vi.fn();
const mockMergeGuestCartIntoCustomerCart = vi.fn();
const mockIsDatabaseConfigured = vi.fn(() => true);

vi.mock("@/lib/auth/customer-auth", () => ({
  registerCustomer: (...args: unknown[]) => mockRegisterCustomer(...args),
  loginCustomer: (...args: unknown[]) => mockLoginCustomer(...args),
  getCurrentCustomer: (...args: unknown[]) => mockGetCurrentCustomer(...args),
  revokeCustomerSession: (...args: unknown[]) => mockRevokeCustomerSession(...args),
  resetPasswordWithToken: (...args: unknown[]) => mockResetPasswordWithToken(...args),
}));

vi.mock("@/lib/auth/cookies", () => ({
  setCustomerSessionCookie: (...args: unknown[]) => mockSetCustomerSessionCookie(...args),
  getCustomerSessionCookie: (...args: unknown[]) => mockGetCustomerSessionCookie(...args),
  clearCustomerSessionCookie: (...args: unknown[]) => mockClearCustomerSessionCookie(...args),
  getGuestCartCookie: (...args: unknown[]) => mockGetGuestCartCookie(...args),
  clearGuestCartCookie: (...args: unknown[]) => mockClearGuestCartCookie(...args),
}));

vi.mock("@/features/cart/service", () => ({
  mergeGuestCartIntoCustomerCart: (...args: unknown[]) => mockMergeGuestCartIntoCustomerCart(...args),
}));

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => mockIsDatabaseConfigured(),
  classifyDbError: () => "error",
}));

import { POST as loginPost } from "./login/route";
import { POST as logoutPost } from "./logout/route";
import { GET as meGet } from "./me/route";
import { POST as registerPost } from "./register/route";
import { POST as resetPasswordPost } from "./reset-password/route";

const SAMPLE_CUSTOMER = {
  id: 42,
  publicId: "01CUSTOMERPUBLICID",
  email: "asha@example.com",
  name: "Asha Nair",
  phone: "9876543210",
  emailVerifiedAt: null,
};

function makeJsonReq(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://fazcco.com",
      host: "fazcco.com",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("customer auth API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsDatabaseConfigured.mockReturnValue(true);
    mockGetGuestCartCookie.mockResolvedValue(null);
  });

  it("POST /api/auth/register creates account, sets session cookie, merges guest cart, and omits sensitive fields", async () => {
    const expiresAt = new Date(Date.now() + 86_400_000);
    mockRegisterCustomer.mockResolvedValue({
      customer: { ...SAMPLE_CUSTOMER, passwordHash: "scrypt$secret" },
      session: { rawToken: "cust-raw-token", expiresAt },
    });
    mockGetGuestCartCookie.mockResolvedValue("guest-cart-token-1");

    const res = await registerPost(
      makeJsonReq("https://fazcco.com/api/auth/register", {
        name: "Asha Nair",
        email: "asha@example.com",
        password: "StrongPassword1",
        confirmPassword: "StrongPassword1",
        phone: "9876543210",
      }),
    );

    expect(res.status).toBe(201);
    expect(mockSetCustomerSessionCookie).toHaveBeenCalledWith("cust-raw-token", expiresAt);
    expect(mockMergeGuestCartIntoCustomerCart).toHaveBeenCalledWith("guest-cart-token-1", 42);
    expect(mockClearGuestCartCookie).toHaveBeenCalledTimes(1);

    const json = await res.json();
    expect(json.customer).toEqual({
      publicId: "01CUSTOMERPUBLICID",
      name: "Asha Nair",
      email: "asha@example.com",
      phone: "9876543210",
    });
    expect(JSON.stringify(json)).not.toContain("cust-raw-token");
    expect(JSON.stringify(json)).not.toContain("passwordHash");
  });

  it("POST /api/auth/register rejects mismatched confirmPassword with 400", async () => {
    const res = await registerPost(
      makeJsonReq("https://fazcco.com/api/auth/register", {
        name: "Asha Nair",
        email: "asha@example.com",
        password: "StrongPassword1",
        confirmPassword: "DifferentPassword2",
      }),
    );

    expect(res.status).toBe(400);
    expect(mockRegisterCustomer).not.toHaveBeenCalled();
  });

  it("POST /api/auth/register handles duplicate email with 409 conflict", async () => {
    mockRegisterCustomer.mockRejectedValue(new ConflictError("Unable to create account with the provided details."));

    const res = await registerPost(
      makeJsonReq("https://fazcco.com/api/auth/register", {
        name: "Asha Nair",
        email: "asha@example.com",
        password: "StrongPassword1",
        confirmPassword: "StrongPassword1",
      }),
    );

    expect(res.status).toBe(409);
    expect(mockSetCustomerSessionCookie).not.toHaveBeenCalled();
  });

  it("POST /api/auth/login authenticates customer, sets cookie, and merges guest cart", async () => {
    const expiresAt = new Date(Date.now() + 86_400_000);
    mockLoginCustomer.mockResolvedValue({
      customer: SAMPLE_CUSTOMER,
      session: { rawToken: "login-raw-token", expiresAt },
    });
    mockGetGuestCartCookie.mockResolvedValue("guest-cart-token-2");

    const res = await loginPost(
      makeJsonReq("https://fazcco.com/api/auth/login", {
        email: "asha@example.com",
        password: "StrongPassword1",
      }),
    );

    expect(res.status).toBe(200);
    expect(mockSetCustomerSessionCookie).toHaveBeenCalledWith("login-raw-token", expiresAt);
    expect(mockMergeGuestCartIntoCustomerCart).toHaveBeenCalledWith("guest-cart-token-2", 42);
    expect(mockClearGuestCartCookie).toHaveBeenCalledTimes(1);

    const json = await res.json();
    expect(json.customer.email).toBe("asha@example.com");
    expect(JSON.stringify(json)).not.toContain("login-raw-token");
  });

  it("POST /api/auth/login returns 401 on invalid credentials and 429 on rate limit", async () => {
    mockLoginCustomer.mockRejectedValueOnce(new AuthenticationError("Invalid email or password."));
    const invalidRes = await loginPost(
      makeJsonReq("https://fazcco.com/api/auth/login", { email: "asha@example.com", password: "wrong" }),
    );
    expect(invalidRes.status).toBe(401);
    expect(mockSetCustomerSessionCookie).not.toHaveBeenCalled();

    mockLoginCustomer.mockRejectedValueOnce(new RateLimitError(60));
    const rateRes = await loginPost(
      makeJsonReq("https://fazcco.com/api/auth/login", { email: "asha@example.com", password: "wrong" }),
    );
    expect(rateRes.status).toBe(429);
    expect(rateRes.headers.get("retry-after")).toBe("60");
  });

  it("POST /api/auth/login rejects cross-origin CSRF requests with 403", async () => {
    const res = await loginPost(
      makeJsonReq(
        "https://fazcco.com/api/auth/login",
        { email: "asha@example.com", password: "StrongPassword1" },
        { origin: "https://attacker.example" },
      ),
    );
    expect(res.status).toBe(403);
    expect(mockLoginCustomer).not.toHaveBeenCalled();
  });

  it("GET /api/auth/me returns null when signed out and safe profile when signed in", async () => {
    mockGetCurrentCustomer.mockResolvedValueOnce(null);
    const anonRes = await meGet();
    expect(anonRes.status).toBe(200);
    expect(await anonRes.json()).toEqual({ customer: null });

    mockGetCurrentCustomer.mockResolvedValueOnce(SAMPLE_CUSTOMER);
    const authRes = await meGet();
    expect(authRes.status).toBe(200);
    const json = await authRes.json();
    expect(json.customer).toEqual({
      publicId: "01CUSTOMERPUBLICID",
      name: "Asha Nair",
      email: "asha@example.com",
      phone: "9876543210",
      emailVerified: false,
    });
    expect(json.customer.id).toBeUndefined();
  });

  it("POST /api/auth/logout revokes session token and clears cookie", async () => {
    mockGetCustomerSessionCookie.mockResolvedValue("active-cust-token");
    const res = await logoutPost(makeJsonReq("https://fazcco.com/api/auth/logout", {}));
    expect(res.status).toBe(200);
    expect(mockRevokeCustomerSession).toHaveBeenCalledWith("active-cust-token");
    expect(mockClearCustomerSessionCookie).toHaveBeenCalledTimes(1);
  });

  it("POST /api/auth/reset-password updates password and clears session cookie", async () => {
    mockResetPasswordWithToken.mockResolvedValue(undefined);
    const res = await resetPasswordPost(
      makeJsonReq("https://fazcco.com/api/auth/reset-password", {
        token: "valid-reset-token-1234567890",
        password: "NewStrongPassword1",
      }),
    );
    expect(res.status).toBe(200);
    expect(mockResetPasswordWithToken).toHaveBeenCalledWith("valid-reset-token-1234567890", "NewStrongPassword1");
    expect(mockClearCustomerSessionCookie).toHaveBeenCalledTimes(1);

    mockResetPasswordWithToken.mockRejectedValueOnce(new ValidationError("This password reset link is invalid or has expired."));
    const badRes = await resetPasswordPost(
      makeJsonReq("https://fazcco.com/api/auth/reset-password", {
        token: "expired-reset-token-12345678",
        password: "NewStrongPassword1",
      }),
    );
    expect(badRes.status).toBe(400);
  });
});
