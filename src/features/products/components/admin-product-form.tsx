"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { MediaPickerOption } from "@/features/categories/service";
import Badge from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/fields";
import { ConfirmDialog } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import MediaPickerModal from "@/features/media/components/media-picker-modal";
import type { MediaAssetDto } from "@/features/media/service";
import type { AdminProductDetailDto, ProductStatus } from "../admin-service";
import type { ProductFaqItem } from "../supplementary";
import type { PackStyle } from "../types";
import AdminSupplementaryFields from "./admin-supplementary-fields";

type CategoryOption = { publicId: string; name: string; slug: string; isActive: boolean };

type VariantRowState = {
  key: string;
  publicId?: string;
  label: string;
  sku: string;
  priceInr: string;
  salePriceInr: string;
  sortOrder: string;
  isActive: boolean;
  onHand?: number;
  reserved?: number;
  available?: number;
};

type ImageRowState = {
  assetId: string;
  url: string;
  altText: string;
  sortOrder: number;
};

function slugifyClient(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 160);
}

function paiseToInrInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

function inrInputToPaise(val: string): number | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return Number.NaN;
  return Math.round(num * 100);
}

function newVariantRow(index: number): VariantRowState {
  return {
    key: `new-${Date.now()}-${index}`,
    label: "",
    sku: "",
    priceInr: "",
    salePriceInr: "",
    sortOrder: String(index),
    isActive: true,
  };
}

export default function AdminProductForm({
  product,
  categoryOptions,
  canWrite,
}: {
  product?: AdminProductDetailDto;
  categoryOptions: CategoryOption[];
  mediaOptions?: MediaPickerOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const isEditing = Boolean(product);

  const [name, setName] = useState(product?.name ?? "");
  const [slug, setSlug] = useState(product?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(isEditing);
  const [stepLabel, setStepLabel] = useState(product?.stepLabel ?? "Skincare");
  const [description, setDescription] = useState(product?.description ?? "");
  const [status, setStatus] = useState<ProductStatus>(product?.status ?? "draft");
  const [isFeatured, setIsFeatured] = useState(product?.isFeatured ?? false);
  const [packStyle, setPackStyle] = useState<PackStyle>(product?.packStyle ?? "jar");
  const [tint, setTint] = useState(product?.tint ?? "#e5d6bb");
  const [seoTitle, setSeoTitle] = useState(product?.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(product?.seoDescription ?? "");
  const [ingredients, setIngredients] = useState<string[]>(product?.ingredients ?? []);
  const [howToUse, setHowToUse] = useState<string[]>(product?.howToUse ?? []);
  const [additionalInfo, setAdditionalInfo] = useState(product?.additionalInfo ?? "");
  const [faqs, setFaqs] = useState<ProductFaqItem[]>(product?.faqs ?? []);

  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>(
    product?.categories.map((c) => c.publicId) ?? [],
  );
  const [primaryCategoryId, setPrimaryCategoryId] = useState<string>(
    product?.categories.find((c) => c.isPrimary)?.publicId ?? product?.categories[0]?.publicId ?? "",
  );

  const [variants, setVariants] = useState<VariantRowState[]>(
    product?.variants.map((v, idx) => ({
      key: v.publicId,
      publicId: v.publicId,
      label: v.label,
      sku: v.sku,
      priceInr: paiseToInrInput(v.pricePaise),
      salePriceInr: paiseToInrInput(v.salePricePaise),
      sortOrder: String(v.sortOrder ?? idx),
      isActive: v.isActive,
      onHand: v.onHand,
      reserved: v.reserved,
      available: v.available,
    })) ?? [newVariantRow(0)],
  );

  const [images, setImages] = useState<ImageRowState[]>(
    product?.images.map((img) => ({
      assetId: img.assetId,
      url: img.url,
      altText: img.altText ?? "",
      sortOrder: img.sortOrder,
    })) ?? [],
  );
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  function toggleCategory(catPubId: string, checked: boolean) {
    setSelectedCategoryIds((prev) => {
      const next = checked ? [...prev, catPubId] : prev.filter((id) => id !== catPubId);
      if (!next.includes(primaryCategoryId)) {
        setPrimaryCategoryId(next[0] ?? "");
      }
      return next;
    });
  }

  function updateVariant(index: number, patch: Partial<VariantRowState>) {
    setVariants((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  function addVariant() {
    setVariants((prev) => [...prev, newVariantRow(prev.length)]);
  }

  function removeVariant(index: number) {
    if (variants.length <= 1) return;
    setVariants((prev) => prev.filter((_, idx) => idx !== index));
  }

  function addMediaAsset(asset: MediaAssetDto) {
    if (images.some((i) => i.assetId === asset.publicId)) return;
    setImages((prev) => [
      ...prev,
      { assetId: asset.publicId, url: asset.secureUrl, altText: asset.altText ?? "", sortOrder: prev.length },
    ]);
  }

  function moveImage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return next.map((row, idx) => ({ ...row, sortOrder: idx }));
    });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canWrite || saving) return;

    setFormError(null);
    setSuccessMsg(null);

    const parsedVariants = [];
    for (let i = 0; i < variants.length; i++) {
      const row = variants[i]!;
      const pricePaise = inrInputToPaise(row.priceInr);
      const salePricePaise = inrInputToPaise(row.salePriceInr);
      if (pricePaise === null || !Number.isInteger(pricePaise) || pricePaise < 100) {
        setFormError(`Variant #${i + 1}: enter a valid regular price (at least ₹1).`);
        return;
      }
      if (salePricePaise !== null && (!Number.isInteger(salePricePaise) || salePricePaise < 100)) {
        setFormError(`Variant #${i + 1}: sale price must be at least ₹1 or left blank.`);
        return;
      }
      if (salePricePaise !== null && salePricePaise >= pricePaise) {
        setFormError(`Variant #${i + 1}: sale price must be less than the regular price.`);
        return;
      }
      parsedVariants.push({
        ...(row.publicId ? { publicId: row.publicId } : {}),
        label: row.label.trim(),
        sku: row.sku.trim(),
        pricePaise,
        salePricePaise,
        sortOrder: Number.parseInt(row.sortOrder, 10) || 0,
        isActive: row.isActive,
      });
    }

    const payload = {
      name: name.trim(),
      slug: slug.trim() || undefined,
      stepLabel: stepLabel.trim() || "Skincare",
      description: description.trim(),
      status,
      isFeatured,
      packStyle,
      tint: tint.trim(),
      seoTitle: seoTitle.trim() || null,
      seoDescription: seoDescription.trim() || null,
      ingredients: ingredients.map((i) => i.trim()).filter(Boolean),
      howToUse: howToUse.map((s) => s.trim()).filter(Boolean),
      additionalInfo: additionalInfo.trim() || null,
      faqs: faqs
        .map((f) => ({ ...f, question: f.question.trim(), answer: f.answer.trim() }))
        .filter((f) => f.question.length > 0 || f.answer.length > 0),
      categoryIds: selectedCategoryIds,
      primaryCategoryId: primaryCategoryId || null,
      variants: parsedVariants,
      images: images.map((img, idx) => ({
        assetId: img.assetId,
        altText: img.altText.trim() || null,
        sortOrder: idx,
      })),
    };

    setSaving(true);
    try {
      const url = product ? `/api/admin/products/${product.publicId}` : "/api/admin/products";
      const method = product ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error?.message ?? "Could not save product.");
        return;
      }

      if (!product) {
        router.replace(`/admin/products/${json.product.publicId}`);
        router.refresh();
      } else {
        setSuccessMsg("Product saved.");
        router.refresh();
      }
    } catch {
      setFormError("Unable to reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive() {
    if (!product || actionBusy) return;
    setActionBusy(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/admin/products/${product.publicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "archived" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error?.message ?? "Could not archive product.");
        return;
      }
      setStatus("archived");
      setArchiveOpen(false);
      setSuccessMsg("Product archived.");
      router.refresh();
    } catch {
      setFormError("Unable to reach the server. Please try again.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDelete() {
    if (!product || actionBusy) return;
    setActionBusy(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/admin/products/${product.publicId}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error?.message ?? "Could not delete product.");
        setDeleteOpen(false);
        return;
      }
      router.replace("/admin/products");
      router.refresh();
    } catch {
      setFormError("Unable to reach the server. Please try again.");
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-8">
      {formError && (
        <p role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
          {formError}
        </p>
      )}
      {successMsg && (
        <p role="status" aria-live="polite" className="border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
          {successMsg}
        </p>
      )}

      {/* 1. Product Info */}
      <section className="border border-ink/20 bg-paper p-5 sm:p-6">
        <h2 className={`mb-4 ${adminType.sectionHeading}`}>Product Information</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="prod-name"
            label="Product name"
            required
            disabled={!canWrite || saving}
            value={name}
            onChange={(e) => {
              const next = e.target.value;
              setName(next);
              if (!isEditing && !slugTouched) setSlug(slugifyClient(next));
            }}
          />
          <TextField
            id="prod-slug"
            label="URL slug"
            hint="Lowercase letters, numbers, and hyphens."
            disabled={!canWrite || saving}
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
          />
          <TextField
            id="prod-step"
            label="Routine step label"
            hint="e.g. Cleanse, Tone, Treat, Moisturise"
            required
            disabled={!canWrite || saving}
            value={stepLabel}
            onChange={(e) => setStepLabel(e.target.value)}
          />
          <SelectField
            id="prod-status-select"
            label="Status"
            required
            disabled={!canWrite || saving}
            value={status}
            onChange={(e) => setStatus(e.target.value as ProductStatus)}
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </SelectField>
          <SelectField
            id="prod-pack"
            label="Packaging illustration style"
            disabled={!canWrite || saving}
            value={packStyle}
            onChange={(e) => setPackStyle(e.target.value as PackStyle)}
          >
            <option value="jar">Jar</option>
            <option value="pump">Pump</option>
            <option value="dropper">Dropper</option>
            <option value="box">Box</option>
            <option value="creamBox">Cream Box</option>
            <option value="sachet">Sachet</option>
          </SelectField>
          <TextField
            id="prod-tint"
            label="Fallback tint hex"
            hint="6-digit hex colour, e.g. #e5d6bb"
            disabled={!canWrite || saving}
            value={tint}
            onChange={(e) => setTint(e.target.value)}
          />
        </div>

        <div className="mt-4">
          <TextAreaField
            id="prod-description"
            label="Description"
            required
            rows={5}
            disabled={!canWrite || saving}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="mt-4">
          <CheckboxField
            id="prod-featured"
            checked={isFeatured}
            disabled={!canWrite || saving}
            onChange={(e) => setIsFeatured(e.target.checked)}
          >
            Feature this product on the storefront homepage
          </CheckboxField>
        </div>
      </section>

      {/* 2. Categories */}
      <section className="border border-ink/20 bg-paper p-5 sm:p-6">
        <h2 className={`mb-2 ${adminType.sectionHeading}`}>Categories</h2>
        <p className="mb-4 text-sm text-ink/75">
          Assign at least one category before publishing as Active.
        </p>
        {categoryOptions.length === 0 ? (
          <p className="text-sm text-ink/70">No categories available.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              {categoryOptions.map((cat) => (
                <CheckboxField
                  key={cat.publicId}
                  id={`cat-${cat.publicId}`}
                  checked={selectedCategoryIds.includes(cat.publicId)}
                  disabled={!canWrite || saving}
                  onChange={(e) => toggleCategory(cat.publicId, e.target.checked)}
                >
                  {cat.name} {!cat.isActive && <span className="text-xs text-ink/60">(Inactive)</span>}
                </CheckboxField>
              ))}
            </div>
            {selectedCategoryIds.length > 0 && (
              <SelectField
                id="prod-primary-cat"
                label="Primary category"
                disabled={!canWrite || saving}
                value={primaryCategoryId}
                onChange={(e) => setPrimaryCategoryId(e.target.value)}
              >
                {categoryOptions
                  .filter((c) => selectedCategoryIds.includes(c.publicId))
                  .map((c) => (
                    <option key={c.publicId} value={c.publicId}>
                      {c.name}
                    </option>
                  ))}
              </SelectField>
            )}
          </div>
        )}
      </section>

      {/* 3. Variants & Pricing */}
      <section className="border border-ink/20 bg-paper p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={adminType.sectionHeading}>Variants &amp; Pricing (INR)</h2>
            <p className="mt-1 text-sm text-ink/75">
              Every product requires at least one active variant before going Active. New variants start at 0 stock; stock adjustments arrive in Phase 3.3C.
            </p>
          </div>
          {canWrite && (
            <Button type="button" variant="outline" onClick={addVariant} disabled={saving}>
              Add variant
            </Button>
          )}
        </div>

        <div className="space-y-4">
          {variants.map((v, idx) => (
            <div key={v.key} className="border border-ink/15 bg-linen/50 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className={adminType.subHeading}>
                  Variant #{idx + 1}
                </span>
                <div className="flex items-center gap-3">
                  {v.publicId && (
                    <Badge tone="neutral" uppercase={false}>
                      Stock: {v.available ?? 0} avail ({v.onHand ?? 0} on hand / {v.reserved ?? 0} res)
                    </Badge>
                  )}
                  {canWrite && variants.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeVariant(idx)}
                      disabled={saving}
                      className="text-xs font-semibold text-error underline hover:text-ink"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <TextField
                  id={`var-label-${idx}`}
                  label="Label"
                  placeholder="e.g. 100 ml"
                  required
                  disabled={!canWrite || saving}
                  value={v.label}
                  onChange={(e) => updateVariant(idx, { label: e.target.value })}
                />
                <TextField
                  id={`var-sku-${idx}`}
                  label="SKU"
                  placeholder="e.g. FZC-FW-100"
                  required
                  disabled={!canWrite || saving}
                  value={v.sku}
                  onChange={(e) => updateVariant(idx, { sku: e.target.value })}
                />
                <TextField
                  id={`var-price-${idx}`}
                  label="Price (₹)"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  disabled={!canWrite || saving}
                  value={v.priceInr}
                  onChange={(e) => updateVariant(idx, { priceInr: e.target.value })}
                />
                <TextField
                  id={`var-sale-${idx}`}
                  label="Sale price (₹)"
                  type="number"
                  step="0.01"
                  min="1"
                  disabled={!canWrite || saving}
                  value={v.salePriceInr}
                  onChange={(e) => updateVariant(idx, { salePriceInr: e.target.value })}
                />
                <TextField
                  id={`var-sort-${idx}`}
                  label="Sort order"
                  type="number"
                  min="0"
                  disabled={!canWrite || saving}
                  value={v.sortOrder}
                  onChange={(e) => updateVariant(idx, { sortOrder: e.target.value })}
                />
              </div>

              <div className="mt-3">
                <CheckboxField
                  id={`var-active-${idx}`}
                  checked={v.isActive}
                  disabled={!canWrite || saving}
                  onChange={(e) => updateVariant(idx, { isActive: e.target.checked })}
                >
                  Variant is active
                </CheckboxField>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Images */}
      <section className="border border-ink/20 bg-paper p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={adminType.sectionHeading}>Product Images</h2>
            <p className="mt-1 text-sm text-ink/75">
              Select or upload Cloudinary images and arrange their gallery order.
            </p>
          </div>
          {canWrite && (
            <Button type="button" variant="outline" onClick={() => setMediaPickerOpen(true)} disabled={saving}>
              Select or upload image
            </Button>
          )}
        </div>

        {images.length === 0 ? (
          <p className="text-sm text-ink/70">No images attached yet; the storefront will display the packaging illustration fallback.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {images.map((img, idx) => (
              <li key={img.assetId} className="flex items-center gap-3 border border-ink/15 p-3">
                <Image src={img.url} alt={img.altText || name} width={56} height={56} className="size-14 shrink-0 object-cover" />
                <div className="min-w-0 flex-1">
                  <TextField
                    id={`img-alt-${idx}`}
                    label={`Alt text (#${idx + 1})`}
                    value={img.altText}
                    disabled={!canWrite || saving}
                    onChange={(e) =>
                      setImages((prev) => prev.map((row, i) => (i === idx ? { ...row, altText: e.target.value } : row)))
                    }
                  />
                </div>
                {canWrite && (
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => moveImage(idx, -1)}
                        disabled={idx === 0 || saving}
                        aria-label={`Move image ${idx + 1} up`}
                        className="border border-ink/20 px-2 py-0.5 text-xs font-medium disabled:opacity-40"
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImage(idx, 1)}
                        disabled={idx === images.length - 1 || saving}
                        aria-label={`Move image ${idx + 1} down`}
                        className="border border-ink/20 px-2 py-0.5 text-xs font-medium disabled:opacity-40"
                      >
                        Down
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs font-semibold text-error underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <MediaPickerModal
        open={mediaPickerOpen}
        onClose={() => setMediaPickerOpen(false)}
        onSelect={addMediaAsset}
        selectedAssetIds={images.map((i) => i.assetId)}
        canUpload={canWrite}
        title="Select Product Image"
      />

      {/* 5. SEO */}
      <section className="border border-ink/20 bg-paper p-5 sm:p-6">
        <h2 className={`mb-4 ${adminType.sectionHeading}`}>SEO Metadata</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="prod-seo-title"
            label="SEO title"
            disabled={!canWrite || saving}
            value={seoTitle}
            onChange={(e) => setSeoTitle(e.target.value)}
          />
          <TextField
            id="prod-seo-desc"
            label="SEO description"
            disabled={!canWrite || saving}
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
          />
        </div>
      </section>

      <AdminSupplementaryFields
        ingredients={ingredients}
        onChangeIngredients={setIngredients}
        howToUse={howToUse}
        onChangeHowToUse={setHowToUse}
        additionalInfo={additionalInfo}
        onChangeAdditionalInfo={setAdditionalInfo}
        faqs={faqs}
        onChangeFaqs={setFaqs}
        disabled={!canWrite || saving}
      />

      {/* Actions */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-3">
          <LinkButton href="/admin/products" variant="outline">
            Back to products
          </LinkButton>
          {canWrite && product && product.status !== "archived" && (
            <Button type="button" variant="quiet" onClick={() => setArchiveOpen(true)} disabled={saving || actionBusy}>
              Archive product
            </Button>
          )}
          {canWrite && product && (
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              disabled={!product.canDelete || saving || actionBusy}
              title={
                product.canDelete
                  ? "Delete product permanently"
                  : "Product has order or inventory history; archive instead"
              }
              className="min-h-12 border border-error/40 px-5 py-3 text-sm font-semibold text-error hover:bg-error hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Delete product
            </button>
          )}
        </div>

        {canWrite && (
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : product ? "Save changes" : "Create product"}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => !actionBusy && setArchiveOpen(false)}
        onConfirm={() => void handleArchive()}
        title="Archive product?"
        description={`"${product?.name}" will be hidden from the storefront while preserving order and inventory history.`}
        confirmLabel="Archive"
        busy={actionBusy}
        typography="sans"
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => !actionBusy && setDeleteOpen(false)}
        onConfirm={() => void handleDelete()}
        title="Delete product?"
        description={`Are you sure you want to permanently delete "${product?.name}" and its variants? This cannot be undone.`}
        confirmLabel="Delete"
        busy={actionBusy}
        typography="sans"
      />
    </form>
  );
}
