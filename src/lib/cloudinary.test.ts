import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { v2 as cloudinary } from "cloudinary";

const mockDestroy = vi.fn();

vi.mock("cloudinary", async (importOriginal) => {
  const actual = await importOriginal<typeof import("cloudinary")>();
  return {
    ...actual,
    v2: {
      ...actual.v2,
      uploader: {
        ...actual.v2.uploader,
        destroy: (...args: unknown[]) => mockDestroy(...args),
      },
    },
  };
});

import {
  CLOUDINARY_MEDIA_FOLDER,
  MAX_MEDIA_BYTES,
  createSignedUploadParams,
  destroyCloudinaryAsset,
  verifyCloudinaryUploadResponse,
} from "./cloudinary";

describe("cloudinary server integration", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
    process.env.CLOUDINARY_API_KEY = "test-api-key";
    process.env.CLOUDINARY_API_SECRET = "test-api-secret-value";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("generates signed upload parameters with folder, allowed formats, overwrite=false, and never exposes apiSecret", () => {
    const signed = createSignedUploadParams();

    expect(signed.cloudName).toBe("demo-cloud");
    expect(signed.apiKey).toBe("test-api-key");
    expect(signed.folder).toBe(CLOUDINARY_MEDIA_FOLDER);
    expect(signed.overwrite).toBe(false);
    expect(signed.uniqueFilename).toBe(true);
    expect(signed.resourceType).toBe("image");
    expect(signed.maxBytes).toBe(MAX_MEDIA_BYTES);
    expect(signed.allowedFormats).toEqual(["jpg", "jpeg", "png", "webp", "avif"]);
    expect(signed.signature).toMatch(/^[a-f0-9]{40}$/);
    expect(JSON.stringify(signed)).not.toContain("test-api-secret-value");
  });

  it("verifies a valid Cloudinary upload response signature and metadata", () => {
    const publicId = `${CLOUDINARY_MEDIA_FOLDER}/serum-123`;
    const version = 1735100000;
    const signature = cloudinary.utils.api_sign_request(
      { public_id: publicId, version },
      "test-api-secret-value",
    );

    const verified = verifyCloudinaryUploadResponse({
      providerPublicId: publicId,
      version,
      signature,
      secureUrl: `https://res.cloudinary.com/demo-cloud/image/upload/v${version}/${publicId}.webp`,
      resourceType: "image",
      format: "webp",
      width: 1000,
      height: 1000,
      bytes: 180_000,
    });

    expect(verified.providerPublicId).toBe(publicId);
    expect(verified.format).toBe("webp");
    expect(verified.bytes).toBe(180_000);
  });

  it("rejects invalid signatures, wrong folders, bad URLs, unsupported formats, and oversized files", () => {
    const publicId = `${CLOUDINARY_MEDIA_FOLDER}/serum-123`;
    const version = 1735100000;
    const validSig = cloudinary.utils.api_sign_request(
      { public_id: publicId, version },
      "test-api-secret-value",
    );

    // Invalid signature
    expect(() =>
      verifyCloudinaryUploadResponse({
        providerPublicId: publicId,
        version,
        signature: "0".repeat(40),
        secureUrl: `https://res.cloudinary.com/demo-cloud/image/upload/v${version}/${publicId}.webp`,
        resourceType: "image",
        format: "webp",
        width: 1000,
        height: 1000,
        bytes: 1000,
      }),
    ).toThrow(/signature/i);

    // Unexpected folder
    const badFolderId = "other-folder/file";
    const badFolderSig = cloudinary.utils.api_sign_request(
      { public_id: badFolderId, version },
      "test-api-secret-value",
    );
    expect(() =>
      verifyCloudinaryUploadResponse({
        providerPublicId: badFolderId,
        version,
        signature: badFolderSig,
        secureUrl: `https://res.cloudinary.com/demo-cloud/image/upload/v${version}/${badFolderId}.webp`,
        resourceType: "image",
        format: "webp",
        width: 1000,
        height: 1000,
        bytes: 1000,
      }),
    ).toThrow(/folder/i);

    // Unexpected secure URL host
    expect(() =>
      verifyCloudinaryUploadResponse({
        providerPublicId: publicId,
        version,
        signature: validSig,
        secureUrl: "https://evil.example/fake.webp",
        resourceType: "image",
        format: "webp",
        width: 1000,
        height: 1000,
        bytes: 1000,
      }),
    ).toThrow(/configured Cloudinary account/i);

    // Unsupported format
    expect(() =>
      verifyCloudinaryUploadResponse({
        providerPublicId: publicId,
        version,
        signature: validSig,
        secureUrl: `https://res.cloudinary.com/demo-cloud/image/upload/v${version}/${publicId}.svg`,
        resourceType: "image",
        format: "svg",
        width: 1000,
        height: 1000,
        bytes: 1000,
      }),
    ).toThrow(/Unsupported image format/i);

    // Oversized file (> 5 MB)
    expect(() =>
      verifyCloudinaryUploadResponse({
        providerPublicId: publicId,
        version,
        signature: validSig,
        secureUrl: `https://res.cloudinary.com/demo-cloud/image/upload/v${version}/${publicId}.webp`,
        resourceType: "image",
        format: "webp",
        width: 1000,
        height: 1000,
        bytes: MAX_MEDIA_BYTES + 1,
      }),
    ).toThrow(/5 MB/i);
  });

  it("handles Cloudinary destroy idempotently for ok and not found, and throws on unexpected results", async () => {
    mockDestroy.mockResolvedValueOnce({ result: "ok" });
    await expect(destroyCloudinaryAsset("fazcco/media/a")).resolves.toEqual({ result: "ok" });

    mockDestroy.mockResolvedValueOnce({ result: "not found" });
    await expect(destroyCloudinaryAsset("fazcco/media/b")).resolves.toEqual({ result: "not found" });

    mockDestroy.mockResolvedValueOnce({ result: "error" });
    await expect(destroyCloudinaryAsset("fazcco/media/c")).rejects.toThrow(/unexpected result/i);
  });
});
