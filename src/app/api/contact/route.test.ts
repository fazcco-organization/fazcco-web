import { beforeEach, describe, expect, it, vi } from "vitest";

const mockIsDatabaseConfigured = vi.fn(() => false);
const mockEnforceRateLimit = vi.fn();
const mockIsContactEmailConfigured = vi.fn(() => false);
const mockGetServerEnv = vi.fn(() => ({
  BREVO_API_KEY: "brevo-key",
  BREVO_SENDER_EMAIL: "noreply@fazcco.com",
  BREVO_SENDER_NAME: "FAZCCO",
  CONTACT_RECIPIENT_EMAIL: "care@fazcco.com",
}));

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => mockIsDatabaseConfigured(),
  classifyDbError: () => "error",
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/lib/env", () => ({
  isContactEmailConfigured: () => mockIsContactEmailConfigured(),
  getServerEnv: () => mockGetServerEnv(),
}));

import { POST } from "./route";

function makeReq(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://fazcco.com/api/contact", {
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

const VALID_PAYLOAD = {
  fullName: "Asha Nair",
  email: "asha@example.com",
  phone: "9876543210",
  subject: "Question about Gentle Face Wash",
  message: "Hi, I would like to know if the Gentle Face Wash is suitable for sensitive skin.",
};

describe("POST /api/contact", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsDatabaseConfigured.mockReturnValue(false);
    mockIsContactEmailConfigured.mockReturnValue(false);
  });

  it("rejects cross-origin CSRF requests with 403", async () => {
    const res = await POST(makeReq(VALID_PAYLOAD, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });

  it("validates fields with Zod and returns 400 on invalid input", async () => {
    const res = await POST(
      makeReq({
        fullName: "A",
        email: "not-an-email",
        phone: "123",
        subject: "Hi",
        message: "Too short",
      }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(json.error.details.fullName).toBeDefined();
    expect(json.error.details.email).toBeDefined();
    expect(json.error.details.phone).toBeDefined();
    expect(json.error.details.subject).toBeDefined();
    expect(json.error.details.message).toBeDefined();
  });

  it("returns 503 EMAIL_NOT_CONFIGURED when email delivery is not configured", async () => {
    const res = await POST(makeReq(VALID_PAYLOAD));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("EMAIL_NOT_CONFIGURED");
  });

  it("sends via Brevo REST API and returns 200 when configured", async () => {
    mockIsContactEmailConfigured.mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ messageId: "msg-1" }), { status: 201 }));

    const res = await POST(makeReq(VALID_PAYLOAD));
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.brevo.com/v3/smtp/email",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "api-key": "brevo-key" }),
      }),
    );
    fetchSpy.mockRestore();
  });

  it("returns 502 EMAIL_DELIVERY_FAILED when Brevo rejects the request", async () => {
    mockIsContactEmailConfigured.mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("Bad Gateway", { status: 500 }));

    const res = await POST(makeReq(VALID_PAYLOAD));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error.code).toBe("EMAIL_DELIVERY_FAILED");
    fetchSpy.mockRestore();
  });

  it("returns 502 EMAIL_DELIVERY_FAILED when Brevo fetch throws a network/timeout error", async () => {
    mockIsContactEmailConfigured.mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("timeout"));

    const res = await POST(makeReq(VALID_PAYLOAD));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error.code).toBe("EMAIL_DELIVERY_FAILED");
    fetchSpy.mockRestore();
  });
});
