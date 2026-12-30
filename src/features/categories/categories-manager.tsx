"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/fields";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import MediaPickerModal from "@/features/media/components/media-picker-modal";
import type { AdminCategoryDto, CategoryListResult, MediaPickerOption } from "./service";

function slugifyClient(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

type FormState = {
  name: string;
  slug: string;
  description: string;
  imageAssetId: string;
  sortOrder: string;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
};

const EMPTY_FORM: FormState = {
  name: "",
  slug: "",
  description: "",
  imageAssetId: "",
  sortOrder: "0",
  isActive: true,
  seoTitle: "",
  seoDescription: "",
};

function toFormState(cat: AdminCategoryDto): FormState {
  return {
    name: cat.name,
    slug: cat.slug,
    description: cat.description ?? "",
    imageAssetId: cat.imageAssetId ?? "",
    sortOrder: String(cat.sortOrder),
    isActive: cat.isActive,
    seoTitle: cat.seoTitle ?? "",
    seoDescription: cat.seoDescription ?? "",
  };
}

export default function CategoriesManager({
  initialData,
  mediaOptions,
  canWrite,
}: {
  initialData: CategoryListResult;
  mediaOptions: MediaPickerOption[];
  canWrite: boolean;
}) {
  const [data, setData] = useState<CategoryListResult>(initialData);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [loading, setLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCategoryDto | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedImagePreview, setSelectedImagePreview] = useState<{ url: string; label: string } | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);

  // Confirmation dialogs
  const [statusTarget, setStatusTarget] = useState<AdminCategoryDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminCategoryDto | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  async function fetchCategories(nextQuery = query, nextStatus = statusFilter, nextPage = 1) {
    setLoading(true);
    setBannerError(null);
    try {
      const sp = new URLSearchParams();
      if (nextQuery.trim()) sp.set("q", nextQuery.trim());
      if (nextStatus !== "all") sp.set("status", nextStatus);
      if (nextPage > 1) sp.set("page", String(nextPage));

      const res = await fetch(`/api/admin/categories?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to load categories.");
        return;
      }
      setData({
        items: json.items,
        total: json.total,
        page: json.page,
        pageSize: json.pageSize,
        totalPages: json.totalPages,
      });
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function openCreateModal() {
    setEditing(null);
    const nextOrder = data.items.length > 0 ? Math.max(...data.items.map((c) => c.sortOrder)) + 1 : 0;
    setForm({ ...EMPTY_FORM, sortOrder: String(nextOrder) });
    setSelectedImagePreview(null);
    setSlugTouched(false);
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  function openEditModal(cat: AdminCategoryDto) {
    setEditing(cat);
    setForm(toFormState(cat));
    setSelectedImagePreview(cat.imageUrl ? { url: cat.imageUrl, label: cat.name } : null);
    setSlugTouched(true);
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;

    setFormError(null);
    setFieldErrors({});
    setSaving(true);

    const payload = {
      name: form.name.trim(),
      slug: form.slug.trim() || undefined,
      description: form.description.trim() || null,
      imageAssetId: form.imageAssetId || null,
      sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
      isActive: form.isActive,
      seoTitle: form.seoTitle.trim() || null,
      seoDescription: form.seoDescription.trim() || null,
    };

    try {
      const url = editing ? `/api/admin/categories/${editing.publicId}` : "/api/admin/categories";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error?.message ?? "Could not save category.");
        if (json.error?.details) setFieldErrors(json.error.details);
        return;
      }

      setModalOpen(false);
      setBannerSuccess(editing ? `Updated "${json.category.name}".` : `Created "${json.category.name}".`);
      await fetchCategories(query, statusFilter, data.page);
    } catch {
      setFormError("Unable to reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmStatusChange() {
    if (!statusTarget || actionBusy) return;
    setActionBusy(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const nextActive = !statusTarget.isActive;
      const res = await fetch(`/api/admin/categories/${statusTarget.publicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Could not update category status.");
        return;
      }
      setBannerSuccess(
        `${statusTarget.name} is now ${nextActive ? "active" : "inactive"}.`,
      );
      setStatusTarget(null);
      await fetchCategories(query, statusFilter, data.page);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || actionBusy) return;
    setActionBusy(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const res = await fetch(`/api/admin/categories/${deleteTarget.publicId}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Could not delete category.");
        setDeleteTarget(null);
        return;
      }
      setBannerSuccess(`Deleted "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await fetchCategories(query, statusFilter, 1);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= data.items.length || actionBusy) return;

    const reordered = [...data.items];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIndex, 0, moved);

    const payload = reordered.map((item, idx) => ({
      publicId: item.publicId,
      sortOrder: idx + 1,
    }));

    setActionBusy(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch("/api/admin/categories/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Could not save category order.");
        return;
      }
      setBannerSuccess("Category order updated.");
      await fetchCategories(query, statusFilter, data.page);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setActionBusy(false);
    }
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBannerSuccess(null);
    void fetchCategories(query, statusFilter, 1);
  }

  const canReorderInline = canWrite && !query.trim() && statusFilter === "all" && data.totalPages === 1 && data.items.length > 1;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-4 border border-ink/20 bg-paper p-4 sm:flex-row sm:items-end sm:justify-between">
        <form onSubmit={handleSearchSubmit} className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end">
          <TextField
            id="cat-search"
            label="Search categories"
            placeholder="Name or slug"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="sm:max-w-xs sm:flex-1"
          />
          <SelectField
            id="cat-status"
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value as "all" | "active" | "inactive";
              setStatusFilter(next);
              setBannerSuccess(null);
              void fetchCategories(query, next, 1);
            }}
            className="sm:w-40"
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectField>
          <Button type="submit" variant="outline" disabled={loading}>
            {loading ? "Loading…" : "Filter"}
          </Button>
        </form>

        {canWrite && (
          <Button type="button" onClick={openCreateModal} className="shrink-0">
            New category
          </Button>
        )}
      </div>

      {/* Feedback banners */}
      {bannerError && (
        <p role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
          {bannerError}
        </p>
      )}
      {bannerSuccess && (
        <p role="status" aria-live="polite" className="border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
          {bannerSuccess}
        </p>
      )}

      {/* Listing */}
      {data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="package" typography="sans" title="No categories found" className="py-10">
            <p>
              {query.trim() || statusFilter !== "all"
                ? "Try clearing your search or status filter."
                : "Create your first category to organise products."}
            </p>
          </StatePanel>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto border border-ink/20 bg-paper md:block">
            <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
              <thead>
                <tr className={adminType.tableHeadRow}>
                  <th className="whitespace-nowrap px-4 py-3">Order</th>
                  <th className="whitespace-nowrap px-4 py-3">Category</th>
                  <th className="whitespace-nowrap px-4 py-3">Slug</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Products</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  {canWrite && <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((cat, index) => (
                  <tr key={cat.publicId}>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-6 font-medium">{cat.sortOrder}</span>
                        {canReorderInline && (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              aria-label={`Move ${cat.name} up`}
                              disabled={index === 0 || actionBusy}
                              onClick={() => void handleMove(index, -1)}
                              className="border border-ink/20 px-2 py-1 text-xs hover:bg-ink/10 disabled:opacity-35"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${cat.name} down`}
                              disabled={index === data.items.length - 1 || actionBusy}
                              onClick={() => void handleMove(index, 1)}
                              className="border border-ink/20 px-2 py-1 text-xs hover:bg-ink/10 disabled:opacity-35"
                            >
                              ↓
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {cat.imageUrl ? (
                          <Image
                            src={cat.imageUrl}
                            alt={cat.name}
                            width={40}
                            height={40}
                            className="size-10 shrink-0 border border-ink/15 object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="grid size-10 shrink-0 place-items-center border border-ink/15 bg-stone text-xs font-semibold text-olive"
                          >
                            {cat.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold">{cat.name}</p>
                          {cat.description && (
                            <p className="max-w-xs truncate text-xs text-ink/70">{cat.description}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink/80">{cat.slug}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{cat.productCount}</td>
                    <td className="px-4 py-3">
                      <Badge tone={cat.isActive ? "success" : "neutral"} uppercase={false}>
                        {cat.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    {canWrite && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(cat)}
                            className="min-h-9 border border-olive/35 px-3 py-1 text-xs font-semibold hover:bg-olive hover:text-white"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setStatusTarget(cat)}
                            className="min-h-9 border border-ink/25 px-3 py-1 text-xs font-semibold hover:bg-ink/10"
                          >
                            {cat.isActive ? "Deactivate" : "Activate"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(cat)}
                            disabled={cat.productCount > 0}
                            title={
                              cat.productCount > 0
                                ? "Linked to products; deactivate instead"
                                : "Delete category"
                            }
                            className="min-h-9 border border-error/40 px-3 py-1 text-xs font-semibold text-error hover:bg-error hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="grid gap-3 md:hidden">
            {data.items.map((cat, index) => (
              <li key={cat.publicId} className="border border-ink/20 bg-paper p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{cat.name}</p>
                    <p className="font-mono text-xs text-ink/70">{cat.slug}</p>
                  </div>
                  <Badge tone={cat.isActive ? "success" : "neutral"} uppercase={false}>
                    {cat.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                {cat.description && <p className="mt-2 text-sm text-ink/80">{cat.description}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-ink/75">
                  <span>Order: {cat.sortOrder}</span>
                  <span>Products: {cat.productCount}</span>
                </div>
                {canWrite && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => openEditModal(cat)} className="min-h-10 px-3 py-2 text-xs">
                      Edit
                    </Button>
                    <Button variant="quiet" onClick={() => setStatusTarget(cat)} className="min-h-10 px-3 py-2 text-xs">
                      {cat.isActive ? "Deactivate" : "Activate"}
                    </Button>
                    {canReorderInline && (
                      <>
                        <Button
                          variant="quiet"
                          disabled={index === 0 || actionBusy}
                          onClick={() => void handleMove(index, -1)}
                          className="min-h-10 px-3 py-2 text-xs"
                        >
                          Move up
                        </Button>
                        <Button
                          variant="quiet"
                          disabled={index === data.items.length - 1 || actionBusy}
                          onClick={() => void handleMove(index, 1)}
                          className="min-h-10 px-3 py-2 text-xs"
                        >
                          Move down
                        </Button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(cat)}
                      disabled={cat.productCount > 0}
                      className="min-h-10 border border-error/40 px-3 py-2 text-xs font-semibold text-error disabled:opacity-40"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {/* Pagination */}
          {data.totalPages > 1 && (
            <div className="flex items-center justify-between border border-ink/20 bg-paper px-4 py-3 text-sm">
              <span>
                Page {data.page} of {data.totalPages} ({data.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={data.page <= 1 || loading}
                  onClick={() => void fetchCategories(query, statusFilter, data.page - 1)}
                  className="min-h-10 px-4 py-2 text-xs"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={data.page >= data.totalPages || loading}
                  onClick={() => void fetchCategories(query, statusFilter, data.page + 1)}
                  className="min-h-10 px-4 py-2 text-xs"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : "New Category"}
        maxWidthClass="max-w-xl"
        typography="sans"
      >
        <form onSubmit={handleSave} noValidate className="grid gap-4">
          {formError && (
            <p role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
              {formError}
            </p>
          )}

          <TextField
            id="cat-name"
            label="Category name"
            required
            value={form.name}
            onChange={(e) => {
              const name = e.target.value;
              setForm((prev) => ({
                ...prev,
                name,
                slug: !editing && !slugTouched ? slugifyClient(name) : prev.slug,
              }));
            }}
            error={fieldErrors.name?.[0]}
            disabled={saving}
          />

          <TextField
            id="cat-slug"
            label="URL slug"
            hint="Lowercase letters, numbers, and hyphens only."
            value={form.slug}
            onChange={(e) => {
              setSlugTouched(true);
              setForm((prev) => ({ ...prev, slug: e.target.value }));
            }}
            error={fieldErrors.slug?.[0]}
            disabled={saving}
          />

          <TextAreaField
            id="cat-description"
            label="Description"
            rows={3}
            value={form.description}
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            error={fieldErrors.description?.[0]}
            disabled={saving}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="cat-sort"
              label="Sort order"
              type="number"
              min={0}
              max={99999}
              value={form.sortOrder}
              onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: e.target.value }))}
              error={fieldErrors.sortOrder?.[0]}
              disabled={saving}
            />

            <div>
              <span className="mb-1.5 block text-sm font-semibold text-ink">
                Category image
              </span>
              <div className="flex items-center gap-3 border border-ink/20 bg-paper p-2.5">
                {selectedImagePreview ? (
                  <Image
                    src={selectedImagePreview.url}
                    alt={selectedImagePreview.label}
                    width={44}
                    height={44}
                    className="size-11 shrink-0 object-cover"
                  />
                ) : (
                  <div className="grid size-11 shrink-0 place-items-center border border-dashed border-ink/25 text-xs text-ink/55">
                    None
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-ink/80">
                    {form.imageAssetId
                      ? selectedImagePreview?.label || form.imageAssetId
                      : "No image selected"}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setMediaPickerOpen(true)}
                      disabled={saving}
                    >
                      {form.imageAssetId ? "Change image" : "Choose image"}
                    </Button>
                    {form.imageAssetId && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving}
                        onClick={() => {
                          setForm((prev) => ({ ...prev, imageAssetId: "" }));
                          setSelectedImagePreview(null);
                        }}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              {fieldErrors.imageAssetId?.[0] && (
                <p className="mt-1 text-xs text-error">{fieldErrors.imageAssetId[0]}</p>
              )}
              {mediaOptions.length === 0 && !form.imageAssetId && (
                <p className="mt-1 text-xs text-ink/65">
                  Choose from the Media Library or upload a new image.
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="cat-seo-title"
              label="SEO title"
              value={form.seoTitle}
              onChange={(e) => setForm((prev) => ({ ...prev, seoTitle: e.target.value }))}
              error={fieldErrors.seoTitle?.[0]}
              disabled={saving}
            />
            <TextField
              id="cat-seo-desc"
              label="SEO description"
              value={form.seoDescription}
              onChange={(e) => setForm((prev) => ({ ...prev, seoDescription: e.target.value }))}
              error={fieldErrors.seoDescription?.[0]}
              disabled={saving}
            />
          </div>

          <CheckboxField
            id="cat-active"
            checked={form.isActive}
            onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
            disabled={saving}
          >
            Active (visible in storefront category navigation)
          </CheckboxField>

          <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : "Create category"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => !actionBusy && setStatusTarget(null)}
        onConfirm={() => void handleConfirmStatusChange()}
        title={statusTarget?.isActive ? "Deactivate category?" : "Activate category?"}
        description={
          statusTarget?.isActive
            ? `"${statusTarget.name}" will be hidden from storefront navigation while preserving all product relationships.`
            : `"${statusTarget?.name}" will become visible in storefront navigation.`
        }
        confirmLabel={statusTarget?.isActive ? "Deactivate" : "Activate"}
        busy={actionBusy}
        typography="sans"
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !actionBusy && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete category?"
        description={`Are you sure you want to permanently delete "${deleteTarget?.name}"? This cannot be undone.`}
        confirmLabel="Delete"
        busy={actionBusy}
        typography="sans"
      />

      <MediaPickerModal
        open={mediaPickerOpen}
        onClose={() => setMediaPickerOpen(false)}
        onSelect={(asset) => {
          setForm((prev) => ({ ...prev, imageAssetId: asset.publicId }));
          setSelectedImagePreview({
            url: asset.secureUrl,
            label: asset.altText || asset.providerPublicId,
          });
        }}
        selectedAssetIds={form.imageAssetId ? [form.imageAssetId] : []}
        canUpload={canWrite}
        title="Select Category Image"
      />
    </div>
  );
}
