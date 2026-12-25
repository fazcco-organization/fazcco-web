import type { MediaAssetDto } from "./service";

export const CLIENT_MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const CLIENT_ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

export type UploadStage = "signing" | "uploading" | "registering";

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateMediaFile(file: File): string | null {
  if (!CLIENT_ALLOWED_MIME_TYPES.has(file.type)) {
    return "Unsupported file type. Please select a JPG, PNG, WebP, or AVIF image.";
  }
  if (file.size <= 0) {
    return "The selected file is empty.";
  }
  if (file.size > CLIENT_MAX_MEDIA_BYTES) {
    return "Image exceeds the 5 MB maximum upload size.";
  }
  return null;
}

type SignResponse = {
  upload?: {
    cloudName: string;
    apiKey: string;
    timestamp: number;
    signature: string;
    folder: string;
    allowedFormats: string[];
    overwrite: boolean;
    uniqueFilename: boolean;
    uploadUrl: string;
  };
  error?: { message?: string };
};

type CloudinaryUploadResponse = {
  public_id?: string;
  version?: number;
  signature?: string;
  secure_url?: string;
  resource_type?: string;
  format?: string;
  width?: number;
  height?: number;
  bytes?: number;
  error?: { message?: string };
};

export async function uploadImageToCloudinaryAndRegister(
  file: File,
  opts: { altText?: string | null; onStage?: (stage: UploadStage) => void } = {},
): Promise<MediaAssetDto> {
  const clientError = validateMediaFile(file);
  if (clientError) {
    throw new Error(clientError);
  }

  opts.onStage?.("signing");
  const signRes = await fetch("/api/admin/media/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type,
      bytes: file.size,
    }),
  });
  const signJson = (await signRes.json()) as SignResponse;
  if (!signRes.ok || !signJson.upload) {
    throw new Error(signJson.error?.message ?? "Could not authorize image upload.");
  }

  const u = signJson.upload;
  opts.onStage?.("uploading");

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", u.apiKey);
  formData.append("timestamp", String(u.timestamp));
  formData.append("signature", u.signature);
  formData.append("folder", u.folder);
  formData.append("allowed_formats", u.allowedFormats.join(","));
  formData.append("overwrite", String(u.overwrite));
  formData.append("unique_filename", String(u.uniqueFilename));

  const cldRes = await fetch(u.uploadUrl, {
    method: "POST",
    body: formData,
  });
  const cldJson = (await cldRes.json()) as CloudinaryUploadResponse;
  if (!cldRes.ok || !cldJson.public_id || !cldJson.signature || !cldJson.secure_url) {
    throw new Error(cldJson.error?.message ?? "Cloudinary rejected the image upload.");
  }

  opts.onStage?.("registering");
  const regRes = await fetch("/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      providerPublicId: cldJson.public_id,
      version: cldJson.version,
      signature: cldJson.signature,
      secureUrl: cldJson.secure_url,
      resourceType: cldJson.resource_type ?? "image",
      format: cldJson.format,
      width: cldJson.width,
      height: cldJson.height,
      bytes: cldJson.bytes,
      altText: opts.altText ?? null,
    }),
  });

  const regJson = (await regRes.json()) as { asset?: MediaAssetDto; error?: { message?: string } };
  if (!regRes.ok || !regJson.asset) {
    throw new Error(
      regJson.error?.message ??
        "Image uploaded to Cloudinary, but database registration failed. Please contact an administrator before retrying.",
    );
  }

  return regJson.asset;
}
