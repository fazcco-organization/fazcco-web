import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "@/lib/errors";
import { categories, cmsPages, mediaAssets, productImages, siteSettings } from "@/lib/db/schema";

const mockDestroyCloudinaryAsset = vi.fn();

vi.mock("@/lib/cloudinary", async () => {
  const actual = await vi.importActual<typeof import("@/lib/cloudinary")>("@/lib/cloudinary");
  return {
    ...actual,
    destroyCloudinaryAsset: (...args: unknown[]) => mockDestroyCloudinaryAsset(...args),
  };
});

import { requestMediaAssetDeletion } from "./service";

function createProtectionMockDb(opts: {
  siteSettingsRows?: { key: string; valueJson: string }[];
  cmsPageRows?: { slug: string; sectionsJson: string }[];
}) {
  const assetRow = {
    id: 42,
    publicId: "MED42",
    provider: "cloudinary",
    providerPublicId: "fazcco/media/hero-test",
    secureUrl: "https://res.cloudinary.com/qkvot2fh/image/upload/v1/fazcco/media/hero-test.webp",
    resourceType: "image",
    format: "webp",
    width: 1200,
    height: 800,
    bytes: 50000,
    altText: "Hero",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const makeSelectChain = (table: unknown) => ({
    from: (tbl: unknown) => {
      const target = tbl ?? table;
      if (target === mediaAssets) {
        return {
          where: () => ({
            limit: async () => [assetRow],
          }),
        };
      }
      if (target === productImages || target === categories) {
        return {
          where: async () => [{ count: 0 }],
        };
      }
      if (target === siteSettings) {
        return Promise.resolve(opts.siteSettingsRows ?? []);
      }
      if (target === cmsPages) {
        return Promise.resolve(opts.cmsPageRows ?? []);
      }
      return { where: async () => [] };
    },
  });

  const tx = {
    select: () => makeSelectChain(null),
    delete: () => ({ where: async () => ({}) }),
    insert: () => ({
      values: () => ({
        $returningId: async () => [{ id: 100 }],
      }),
    }),
    update: () => ({
      set: () => ({
        where: async () => [{ affectedRows: 1 }],
      }),
    }),
  };

  return {
    ...tx,
    transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
  };
}

describe("media deletion protection across CMS and site_settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDestroyCloudinaryAsset.mockResolvedValue({ result: "ok" });
  });

  it("blocks deletion when asset is referenced in homepage sections", async () => {
    const db = createProtectionMockDb({
      siteSettingsRows: [
        {
          key: "home_sections",
          valueJson: JSON.stringify({
            sections: [
              {
                id: "hero",
                imageUrl:
                  "https://res.cloudinary.com/qkvot2fh/image/upload/v1/fazcco/media/hero-test.webp",
              },
            ],
          }),
        },
      ],
    });

    await expect(
      requestMediaAssetDeletion("MED42", { adminPublicId: "ADM1" }, db as never),
    ).rejects.toThrowError(ConflictError);

    await expect(
      requestMediaAssetDeletion("MED42", { adminPublicId: "ADM1" }, db as never),
    ).rejects.toThrow(/homepage sections/);
  });

  it("blocks deletion when asset is referenced in cms_pages", async () => {
    const db = createProtectionMockDb({
      cmsPageRows: [
        {
          slug: "about",
          sectionsJson: JSON.stringify([
            {
              id: "s1",
              heading: "Story",
              body: ["Image: fazcco/media/hero-test"],
            },
          ]),
        },
      ],
    });

    await expect(
      requestMediaAssetDeletion("MED42", { adminPublicId: "ADM1" }, db as never),
    ).rejects.toThrow(/CMS pages/);
  });

  it("allows deletion when asset is genuinely unused everywhere", async () => {
    const db = createProtectionMockDb({
      siteSettingsRows: [{ key: "home_sections", valueJson: "{}" }],
      cmsPageRows: [{ slug: "about", sectionsJson: "[]" }],
    });

    const res = await requestMediaAssetDeletion("MED42", { adminPublicId: "ADM1" }, db as never);
    expect(res.deleted).toBe(true);
    expect(res.publicId).toBe("MED42");
  });
});
