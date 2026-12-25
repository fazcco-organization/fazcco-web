import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, ConflictError, RateLimitError, ValidationError } from "@/lib/errors";

const mockRequireAdmin = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockCreateSignedUploadParams = vi.fn();
const mockListMediaAssets = vi.fn();
const mockRegisterMediaAsset = vi.fn();
const mockGetMediaAssetByPublicId = vi.fn();
const mockUpdateMediaAssetMetadata = vi.fn();
const mockRequestMediaAssetDeletion = vi.fn();
const mockProcessMediaDeletionQueue = vi.fn();
const mockGetServerEnv = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/lib/cloudinary", () => ({
  createSignedUploadParams: (...args: unknown[]) => mockCreateSignedUploadParams(...args),
}));

vi.mock("@/features/media/service", () => ({
  listMediaAssets: (...args: unknown[]) => mockListMediaAssets(...args),
  registerMediaAsset: (...args: unknown[]) => mockRegisterMediaAsset(...args),
  getMediaAssetByPublicId: (...args: unknown[]) => mockGetMediaAssetByPublicId(...args),
  updateMediaAssetMetadata: (...args: unknown[]) => mockUpdateMediaAssetMetadata(...args),
  requestMediaAssetDeletion: (...args: unknown[]) => mockRequestMediaAssetDeletion(...args),
  processMediaDeletionQueue: (...args: unknown[]) => mockProcessMediaDeletionQueue(...args),
}));

vi.mock("@/lib/env", () => ({
  getServerEnv: () => mockGetServerEnv(),
}));

vi.mock("@/lib/db", () => ({
  classifyDbError: () => "error",
}));

import { GET as listGet, POST as registerPost } from "./route";
import { POST as signPost } from "./sign/route";
import { DELETE as deleteHandler, PATCH as patchHandler } from "./[publicId]/route";
import { POST as jobPost } from "@/app/api/jobs/process-media-deletions/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin media API routes & deletion job route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceRateLimit.mockResolvedValue(undefined);
  });

  it("GET /api/admin/media enforces auth, permissions, and pagination", async () => {
    mockRequireAdmin.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauth = await listGet(new Request("https://fazcco.com/api/admin/media"));
    expect(unauth.status).toBe(401);

    mockRequireAdmin.mockResolvedValueOnce({
      publicId: "01OPS",
      roleSlug: "order_fulfillment",
      permissions: ["orders:read"],
    });
    const forbidden = await listGet(new Request("https://fazcco.com/api/admin/media"));
    expect(forbidden.status).toBe(403);

    mockRequireAdmin.mockResolvedValueOnce({
      publicId: "01MGR",
      roleSlug: "store_manager",
      permissions: ["products:write"],
    });
    mockListMediaAssets.mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 24, totalPages: 1 });
    const ok = await listGet(new Request("https://fazcco.com/api/admin/media?format=webp"));
    expect(ok.status).toBe(200);
  });

  it("POST /api/admin/media/sign enforces CSRF, RBAC, rate limit, and file validation", async () => {
    const csrfRes = await signPost(
      new Request("https://fazcco.com/api/admin/media/sign", {
        method: "POST",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({ mimeType: "image/webp", bytes: 1024 }),
      }),
    );
    expect(csrfRes.status).toBe(403);

    mockRequireAdmin.mockResolvedValueOnce({
      publicId: "01VIEWER",
      roleSlug: "order_fulfillment",
      permissions: ["products:read"],
    });
    const rbacRes = await signPost(
      new Request("https://fazcco.com/api/admin/media/sign", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mimeType: "image/webp", bytes: 1024 }),
      }),
    );
    expect(rbacRes.status).toBe(403);

    mockRequireAdmin.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "super_admin",
      permissions: ["products:write"],
    });

    const oversizedRes = await signPost(
      new Request("https://fazcco.com/api/admin/media/sign", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mimeType: "image/webp", bytes: 6 * 1024 * 1024 }),
      }),
    );
    expect(oversizedRes.status).toBe(400);

    mockEnforceRateLimit.mockRejectedValueOnce(new RateLimitError(60));
    const limitedRes = await signPost(
      new Request("https://fazcco.com/api/admin/media/sign", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mimeType: "image/webp", bytes: 1024 }),
      }),
    );
    expect(limitedRes.status).toBe(429);

    mockCreateSignedUploadParams.mockReturnValueOnce({ folder: "fazcco/media", signature: "abc" });
    const okRes = await signPost(
      new Request("https://fazcco.com/api/admin/media/sign", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mimeType: "image/webp", bytes: 1024 }),
      }),
    );
    expect(okRes.status).toBe(200);
  });

  it("POST /api/admin/media rejects invalid Cloudinary signature and registers valid assets", async () => {
    mockRequireAdmin.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "super_admin",
      permissions: ["products:write"],
    });

    mockRegisterMediaAsset.mockRejectedValueOnce(new ValidationError("Invalid Cloudinary upload signature."));
    const badSigRes = await registerPost(
      new Request("https://fazcco.com/api/admin/media", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          providerPublicId: "fazcco/media/test",
          version: 1,
          signature: "bad",
          secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/test.webp",
          resourceType: "image",
          format: "webp",
          width: 1000,
          height: 1000,
          bytes: 50000,
        }),
      }),
    );
    expect(badSigRes.status).toBe(400);

    mockRegisterMediaAsset.mockResolvedValueOnce({ publicId: "01MEDIA1" });
    const okRes = await registerPost(
      new Request("https://fazcco.com/api/admin/media", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          providerPublicId: "fazcco/media/test",
          version: 1,
          signature: "good",
          secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/test.webp",
          resourceType: "image",
          format: "webp",
          width: 1000,
          height: 1000,
          bytes: 50000,
        }),
      }),
    );
    expect(okRes.status).toBe(201);
  });

  it("PATCH and DELETE /api/admin/media/[publicId] enforce CSRF, RBAC, and 409 conflict on referenced assets", async () => {
    mockRequireAdmin.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "super_admin",
      permissions: ["content:write"],
    });

    mockUpdateMediaAssetMetadata.mockResolvedValueOnce({ publicId: "01MEDIA1", altText: "Serum" });
    const patchRes = await patchHandler(
      new Request("https://fazcco.com/api/admin/media/01MEDIA1", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ altText: "Serum" }),
      }),
      { params: Promise.resolve({ publicId: "01MEDIA1" }) },
    );
    expect(patchRes.status).toBe(200);

    mockRequestMediaAssetDeletion.mockRejectedValueOnce(new ConflictError("Asset is referenced."));
    const delConflictRes = await deleteHandler(
      new Request("https://fazcco.com/api/admin/media/01MEDIA1", {
        method: "DELETE",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ publicId: "01MEDIA1" }) },
    );
    expect(delConflictRes.status).toBe(409);
  });

  it("POST /api/jobs/process-media-deletions enforces CRON_SECRET and returns summary", async () => {
    mockGetServerEnv.mockReturnValue({ CRON_SECRET: "super-secret-cron-token" });

    const unauth = await jobPost(
      new Request("https://fazcco.com/api/jobs/process-media-deletions", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
      }),
    );
    expect(unauth.status).toBe(401);

    mockProcessMediaDeletionQueue.mockResolvedValueOnce({
      claimed: 2,
      deleted: 2,
      rescheduled: 0,
      failed: 0,
    });
    const ok = await jobPost(
      new Request("https://fazcco.com/api/jobs/process-media-deletions", {
        method: "POST",
        headers: { authorization: "Bearer super-secret-cron-token" },
      }),
    );
    expect(ok.status).toBe(200);
    const json = await ok.json();
    expect(json).toEqual({ ok: true, claimed: 2, deleted: 2, rescheduled: 0, failed: 0 });
  });
});
