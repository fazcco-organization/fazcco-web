import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import MediaLibraryManager from "./media-library-manager";
import MediaPickerModal from "./media-picker-modal";
import type { MediaAssetDto } from "../service";
import { CLIENT_MAX_MEDIA_BYTES, validateMediaFile } from "../upload-client";
import AdminProductForm from "@/features/products/components/admin-product-form";

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement("img", { src, alt, className }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

const SAMPLE_ASSET: MediaAssetDto = {
  publicId: "01MEDIA1",
  provider: "cloudinary",
  providerPublicId: "fazcco/media/retinol-cream",
  secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/fazcco/media/retinol-cream.jpg",
  resourceType: "image",
  format: "jpg",
  width: 1000,
  height: 1000,
  bytes: 122347,
  altText: "Retinol Night Cream",
  productUsageCount: 1,
  categoryUsageCount: 0,
  cmsUsageCount: 0,
  referenceCategories: ["products"],
  isInUse: true,
  createdAt: new Date("2026-12-25T00:00:00.000Z"),
  updatedAt: new Date("2026-12-25T00:00:00.000Z"),
};

describe("MediaLibraryManager, MediaPickerModal, and upload validation", () => {
  it("renders empty state when no media assets exist", () => {
    const html = renderToStaticMarkup(
      React.createElement(MediaLibraryManager, {
        initialData: { items: [], total: 0, page: 1, pageSize: 24, totalPages: 1 },
        canWrite: true,
      }),
    );

    expect(html).toContain("No media assets found");
    expect(html).toContain("Upload image");
  });

  it("renders media grid, usage badge, format, dimensions, and pagination", () => {
    const html = renderToStaticMarkup(
      React.createElement(MediaLibraryManager, {
        initialData: { items: [SAMPLE_ASSET], total: 30, page: 1, pageSize: 24, totalPages: 2 },
        canWrite: true,
      }),
    );

    expect(html).toContain("Retinol Night Cream");
    expect(html).toContain("In use");
    expect(html).toContain("1000×1000");
    expect(html).toContain("Page 1 of 2");
  });

  it("renders MediaPickerModal with search and upload controls", () => {
    const html = renderToStaticMarkup(
      React.createElement(MediaPickerModal, {
        open: true,
        onClose: vi.fn(),
        onSelect: vi.fn(),
        selectedAssetIds: ["01MEDIA1"],
        canUpload: true,
      }),
    );

    expect(html).toContain("Select Media Asset");
    expect(html).toContain("Search media");
    expect(html).toContain("Upload new");
  });

  it("renders AdminProductForm with media picker trigger and image reorder controls", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminProductForm, {
        categoryOptions: [{ publicId: "01CAT1", name: "Treatments", slug: "treatments", isActive: true }],
        mediaOptions: [],
        canWrite: true,
        product: {
          publicId: "01PROD1",
          slug: "retinol-night-cream",
          name: "Retinol Night Cream",
          stepLabel: "Treat",
          description: "Night cream.",
          status: "draft",
          isFeatured: false,
          packStyle: "jar",
          tint: "#e5d6bb",
          seoTitle: null,
          seoDescription: null,
          ingredients: [],
          howToUse: [],
          additionalInfo: null,
          faqs: [],
          categories: [{ publicId: "01CAT1", slug: "treatments", name: "Treatments", isPrimary: true }],
          variants: [
            {
              publicId: "01VAR1",
              sku: "RET-50G",
              label: "50 gm",
              pricePaise: 99900,
              salePricePaise: null,
              sortOrder: 0,
              isActive: true,
              onHand: 10,
              reserved: 0,
              available: 10,
              lowStockThreshold: 5,
            },
          ],
          images: [
            {
              assetId: "01MEDIA1",
              url: SAMPLE_ASSET.secureUrl,
              altText: "Retinol Night Cream",
              sortOrder: 0,
            },
          ],
          canDelete: true,
          createdAt: new Date("2026-12-25T00:00:00.000Z"),
          updatedAt: new Date("2026-12-25T00:00:00.000Z"),
        },
      }),
    );

    expect(html).toContain("Select or upload image");
    expect(html).toContain("Move image 1 up");
    expect(html).toContain("Move image 1 down");

    // Ensure MediaPickerModal does NOT render a nested <form> inside AdminProductForm's <form>
    const formMatches = html.match(/<form\b/g) ?? [];
    expect(formMatches).toHaveLength(1);
  });

  it("renders MediaPickerModal without any <form> element and with type='button' on Search", () => {
    const html = renderToStaticMarkup(
      React.createElement(MediaPickerModal, {
        open: true,
        onClose: vi.fn(),
        onSelect: vi.fn(),
        canUpload: true,
      }),
    );

    expect(html).not.toContain("<form");
    expect(html).toContain('type="button"');
  });

  it("validates client upload file MIME types and 5 MB limit", () => {
    expect(validateMediaFile({ type: "image/gif", size: 1000 } as File)).toMatch(/Unsupported file type/i);
    expect(validateMediaFile({ type: "image/webp", size: 0 } as File)).toMatch(/empty/i);
    expect(validateMediaFile({ type: "image/webp", size: CLIENT_MAX_MEDIA_BYTES + 1 } as File)).toMatch(/5 MB/i);
    expect(validateMediaFile({ type: "image/jpeg", size: 1024 } as File)).toBeNull();
    expect(validateMediaFile({ type: "image/avif", size: 1024 } as File)).toBeNull();
  });
});
