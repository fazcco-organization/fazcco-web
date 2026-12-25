import "server-only";
import { v2 as cloudinary } from "cloudinary";
import { getServerEnv } from "@/lib/env";
import { AppError, ValidationError } from "@/lib/errors";

export const CLOUDINARY_MEDIA_FOLDER = "fazcco/media";
export const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_MEDIA_FORMATS = ["jpg", "jpeg", "png", "webp", "avif"] as const;
export const ALLOWED_MEDIA_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

export type AllowedMediaFormat = (typeof ALLOWED_MEDIA_FORMATS)[number];

export type CloudinarySignedUploadParams = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: readonly string[];
  maxBytes: number;
  overwrite: false;
  uniqueFilename: true;
  resourceType: "image";
  uploadUrl: string;
};

export type VerifyCloudinaryUploadInput = {
  providerPublicId: string;
  version: number;
  signature: string;
  secureUrl: string;
  resourceType: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
};

type CloudinaryUtilsWithVerify = typeof cloudinary.utils & {
  verify_api_response_signature(publicId: string, version: number | string, signature: string): boolean;
};

export function getCloudinaryConfig(): { cloudName: string; apiKey: string; apiSecret: string } {
  const env = getServerEnv();
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError("INTERNAL_ERROR", "Cloudinary media storage is not configured.", 500);
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  return { cloudName, apiKey, apiSecret };
}

/**
 * Generates short-lived signed upload parameters for direct browser-to-Cloudinary uploads.
 * Never returns `CLOUDINARY_API_SECRET`.
 */
export function createSignedUploadParams(): CloudinarySignedUploadParams {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign: Record<string, string | number | boolean> = {
    allowed_formats: ALLOWED_MEDIA_FORMATS.join(","),
    folder: CLOUDINARY_MEDIA_FOLDER,
    overwrite: false,
    timestamp,
    unique_filename: true,
  };

  const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

  return {
    cloudName,
    apiKey,
    timestamp,
    signature,
    folder: CLOUDINARY_MEDIA_FOLDER,
    allowedFormats: ALLOWED_MEDIA_FORMATS,
    maxBytes: MAX_MEDIA_BYTES,
    overwrite: false,
    uniqueFilename: true,
    resourceType: "image",
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
  };
}

/**
 * Verifies the Cloudinary upload response signature and enforces all asset constraints
 * (folder, resource type, format, size, dimensions, and HTTPS delivery URL).
 */
export function verifyCloudinaryUploadResponse(input: VerifyCloudinaryUploadInput): {
  providerPublicId: string;
  secureUrl: string;
  resourceType: "image";
  format: AllowedMediaFormat;
  width: number;
  height: number;
  bytes: number;
} {
  const { cloudName } = getCloudinaryConfig();

  const utils = cloudinary.utils as CloudinaryUtilsWithVerify;
  const isSignatureValid = utils.verify_api_response_signature(
    input.providerPublicId,
    input.version,
    input.signature,
  );
  if (!isSignatureValid) {
    throw new ValidationError("Invalid Cloudinary upload signature.");
  }

  if (
    !input.providerPublicId.startsWith(`${CLOUDINARY_MEDIA_FOLDER}/`) ||
    input.providerPublicId.includes("..") ||
    /\s/.test(input.providerPublicId)
  ) {
    throw new ValidationError("Uploaded asset must belong to the approved media folder.");
  }

  if (input.resourceType !== "image") {
    throw new ValidationError("Only image uploads are allowed.");
  }

  const normalizedFormat = input.format.trim().toLowerCase();
  if (!ALLOWED_MEDIA_FORMATS.includes(normalizedFormat as AllowedMediaFormat)) {
    throw new ValidationError(`Unsupported image format. Allowed: ${ALLOWED_MEDIA_FORMATS.join(", ")}.`);
  }

  if (!Number.isInteger(input.bytes) || input.bytes <= 0 || input.bytes > MAX_MEDIA_BYTES) {
    throw new ValidationError("Image exceeds the maximum allowed size of 5 MB.");
  }

  if (
    !Number.isInteger(input.width) ||
    input.width <= 0 ||
    input.width > 20_000 ||
    !Number.isInteger(input.height) ||
    input.height <= 0 ||
    input.height > 20_000
  ) {
    throw new ValidationError("Invalid image dimensions.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.secureUrl);
  } catch {
    throw new ValidationError("Invalid Cloudinary secure URL.");
  }

  const expectedPrefix = `/${cloudName}/image/upload/`;
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== "res.cloudinary.com" ||
    !parsedUrl.pathname.startsWith(expectedPrefix)
  ) {
    throw new ValidationError("Secure URL does not match the configured Cloudinary account.");
  }

  return {
    providerPublicId: input.providerPublicId,
    secureUrl: parsedUrl.toString(),
    resourceType: "image",
    format: normalizedFormat as AllowedMediaFormat,
    width: input.width,
    height: input.height,
    bytes: input.bytes,
  };
}

/**
 * Destroys an asset on Cloudinary. Treats "not found" as idempotent success.
 */
export async function destroyCloudinaryAsset(
  providerPublicId: string,
  resourceType = "image",
): Promise<{ result: string }> {
  getCloudinaryConfig();
  const res = (await cloudinary.uploader.destroy(providerPublicId, {
    resource_type: resourceType,
    invalidate: true,
  })) as { result?: string } | undefined;

  const result = res?.result ?? "unknown";
  if (result !== "ok" && result !== "not found") {
    throw new Error(`Cloudinary destroy returned unexpected result: ${result}`);
  }
  return { result };
}
