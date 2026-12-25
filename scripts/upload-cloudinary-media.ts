import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { eq, and } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { buildPoolOptions, hasDatabaseConfig } from "../src/lib/db/config";
import * as schema from "../src/lib/db/schema";
import { ulid } from "../src/lib/ulid";
import { loadLocalEnv } from "./load-env";

type EditorialUploadSpec = {
  key: string;
  file: string;
};

type ProductMediaUploadSpec = {
  publicIdSlug: string;
  file: string;
  altText: string;
};

const EDITORIAL_UPLOADS: readonly EditorialUploadSpec[] = [
  { key: "cream", file: "public/images/cream.webp" },
  { key: "eye", file: "public/images/eye.webp" },
  { key: "hero", file: "public/images/hero.webp" },
  { key: "open", file: "public/images/open.webp" },
  { key: "range-editorial", file: "public/images/range-editorial.webp" },
  { key: "ritual", file: "public/images/ritual.webp" },
  { key: "routine-editorial", file: "public/images/routine-editorial.webp" },
  { key: "serum-editorial", file: "public/images/serum-editorial.webp" },
  { key: "wash-editorial", file: "public/images/wash-editorial.webp" },
];

// IMG_3112.JPG.jpeg is an exact SHA-256 duplicate of IMG_3108.JPG.jpeg, so it is omitted.
const PRODUCT_MEDIA_UPLOADS: readonly ProductMediaUploadSpec[] = [
  {
    publicIdSlug: "face-wash-box",
    file: "public/client-given-Images/IMG_3104.JPG.jpeg",
    altText: "FAZCCO Glutathione + Vitamin C Face Wash box",
  },
  {
    publicIdSlug: "face-wash-bottle-box",
    file: "public/client-given-Images/IMG_3105.JPG.jpeg",
    altText: "FAZCCO Glutathione + Vitamin C Face Wash bottle and box",
  },
  {
    publicIdSlug: "sunscreen-spf50",
    file: "public/client-given-Images/IMG_3106.JPG.jpeg",
    altText: "FAZCCO Hydra Moisture Sunscreen SPF 50",
  },
  {
    publicIdSlug: "rice-water-toner",
    file: "public/client-given-Images/IMG_3107.JPG.jpeg",
    altText: "FAZCCO Rice Water Toner Face Mist",
  },
  {
    publicIdSlug: "face-wash-benefits",
    file: "public/client-given-Images/IMG_3108.JPG.jpeg",
    altText: "FAZCCO Glutathione + Vitamin C Face Wash benefits",
  },
  {
    publicIdSlug: "beetroot-lip-balm",
    file: "public/client-given-Images/IMG_3109.JPG.jpeg",
    altText: "FAZCCO Beetroot Lip Balm jar and box",
  },
  {
    publicIdSlug: "face-serum",
    file: "public/client-given-Images/IMG_3110.JPG.jpeg",
    altText: "FAZCCO Brightening Revitalizing Anti-Aging Face Serum",
  },
  {
    publicIdSlug: "retinol-night-cream",
    file: "public/client-given-Images/IMG_3111.JPG.jpeg",
    altText: "FAZCCO Retinol Night Cream jar and box",
  },
];

async function uploadToCloudinary(filePath: string, folder: string, publicId: string) {
  const result = await cloudinary.uploader.upload(filePath, {
    folder,
    public_id: publicId,
    overwrite: false,
    unique_filename: false,
    resource_type: "image",
  });
  return {
    providerPublicId: result.public_id,
    secureUrl: result.secure_url,
    format: result.format ?? null,
    width: result.width ?? null,
    height: result.height ?? null,
    bytes: result.bytes ?? null,
  };
}

async function main() {
  const rootDir = path.resolve(import.meta.dirname, "..");
  loadLocalEnv(rootDir);

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must be set.");
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  const editorialResults: Record<string, { secureUrl: string; width: number | null; height: number | null }> = {};
  for (const item of EDITORIAL_UPLOADS) {
    const uploaded = await uploadToCloudinary(path.join(rootDir, item.file), "fazcco/editorial", item.key);
    editorialResults[item.key] = {
      secureUrl: uploaded.secureUrl,
      width: uploaded.width,
      height: uploaded.height,
    };
  }

  const productMediaResults: Array<ProductMediaUploadSpec & Awaited<ReturnType<typeof uploadToCloudinary>>> = [];
  for (const item of PRODUCT_MEDIA_UPLOADS) {
    const uploaded = await uploadToCloudinary(path.join(rootDir, item.file), "fazcco/media", item.publicIdSlug);
    productMediaResults.push({ ...item, ...uploaded });
  }

  let dbRegistered = 0;
  let dbExisting = 0;

  if (hasDatabaseConfig(process.env)) {
    const opts = buildPoolOptions(process.env);
    const pool = mysql.createPool({ ...opts, connectionLimit: 2 });
    try {
      const db = drizzle(pool, { schema, mode: "default" });
      for (const item of productMediaResults) {
        const [existing] = await db
          .select({ id: schema.mediaAssets.id })
          .from(schema.mediaAssets)
          .where(
            and(
              eq(schema.mediaAssets.provider, "cloudinary"),
              eq(schema.mediaAssets.providerPublicId, item.providerPublicId),
            ),
          )
          .limit(1);

        if (existing) {
          dbExisting++;
          continue;
        }

        await db.insert(schema.mediaAssets).values({
          publicId: ulid(),
          provider: "cloudinary",
          providerPublicId: item.providerPublicId,
          secureUrl: item.secureUrl,
          resourceType: "image",
          format: item.format,
          width: item.width,
          height: item.height,
          bytes: item.bytes,
          altText: item.altText,
        });
        dbRegistered++;
      }
    } finally {
      await pool.end();
    }
  }

  console.log(
    JSON.stringify(
      {
        editorial: editorialResults,
        productMedia: productMediaResults.map((m) => ({
          slug: m.publicIdSlug,
          providerPublicId: m.providerPublicId,
          secureUrl: m.secureUrl,
          width: m.width,
          height: m.height,
          altText: m.altText,
        })),
        db: { registered: dbRegistered, existing: dbExisting },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error("Upload failed:", err);
  process.exit(1);
});
