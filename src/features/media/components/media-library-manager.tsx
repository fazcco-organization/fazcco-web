"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/fields";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import type { MediaAssetDto, MediaListResult } from "../service";
import { formatBytes, uploadImageToCloudinaryAndRegister, type UploadStage } from "../upload-client";

const STAGE_LABEL: Record<UploadStage, string> = {
  signing: "Requesting upload signature…",
  uploading: "Uploading image to Cloudinary…",
  registering: "Verifying and saving asset…",
};

export default function MediaLibraryManager({
  initialData,
  canWrite,
}: {
  initialData: MediaListResult;
  canWrite: boolean;
}) {
  const [data, setData] = useState<MediaListResult>(initialData);
  const [q, setQ] = useState("");
  const [format, setFormat] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const [selected, setSelected] = useState<MediaAssetDto | null>(null);
  const [editAltText, setEditAltText] = useState("");
  const [savingAlt, setSavingAlt] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailSuccess, setDetailSuccess] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<MediaAssetDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function fetchList(next: { q?: string; format?: string; page?: number } = {}) {
    const query = next.q !== undefined ? next.q : q;
    const fmt = next.format !== undefined ? next.format : format;
    const page = next.page ?? 1;

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (fmt !== "all") params.set("format", fmt);
      params.set("page", String(page));
      params.set("pageSize", String(data.pageSize || 24));

      const res = await fetch(`/api/admin/media?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not load media assets.");
        return;
      }
      setData(json as MediaListResult);
    } catch {
      setError("Network error while loading media assets.");
    } finally {
      setLoading(false);
    }
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void fetchList({ page: 1 });
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file || !canWrite) return;
    setUploadError(null);
    setUploadSuccess(null);
    try {
      const asset = await uploadImageToCloudinaryAndRegister(file, {
        onStage: (stage) => setUploadStage(stage),
      });
      setUploadSuccess(`Uploaded and registered ${asset.providerPublicId}.`);
      await fetchList({ page: 1 });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploadStage(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function openDetail(asset: MediaAssetDto) {
    setSelected(asset);
    setEditAltText(asset.altText ?? "");
    setDetailError(null);
    setDetailSuccess(null);
  }

  async function handleSaveAltText(e: FormEvent) {
    e.preventDefault();
    if (!selected || !canWrite || savingAlt) return;
    setSavingAlt(true);
    setDetailError(null);
    setDetailSuccess(null);
    try {
      const res = await fetch(`/api/admin/media/${selected.publicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ altText: editAltText.trim() || null }),
      });
      const json = await res.json();
      if (!res.ok || !json.asset) {
        setDetailError(json.error?.message ?? "Could not update alt text.");
        return;
      }
      const updated = json.asset as MediaAssetDto;
      setSelected(updated);
      setData((prev) => ({
        ...prev,
        items: prev.items.map((item) => (item.publicId === updated.publicId ? updated : item)),
      }));
      setDetailSuccess("Alt text saved.");
    } catch {
      setDetailError("Network error while updating alt text.");
    } finally {
      setSavingAlt(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete || !canWrite || deleting) return;
    setDeleting(true);
    setDetailError(null);
    try {
      const res = await fetch(`/api/admin/media/${confirmDelete.publicId}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setDetailError(json.error?.message ?? "Could not delete media asset.");
        setConfirmDelete(null);
        return;
      }
      setConfirmDelete(null);
      setSelected(null);
      await fetchList({ page: data.page });
    } catch {
      setDetailError("Network error while deleting media asset.");
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-4 border border-ink/20 bg-paper p-4 sm:p-5 lg:flex-row lg:items-end lg:justify-between">
        <form onSubmit={handleSearchSubmit} className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end">
          <TextField
            id="media-search"
            label="Search media"
            placeholder="Search by public ID or alt text…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="sm:max-w-xs sm:flex-1"
          />
          <SelectField
            id="media-format"
            label="Format"
            value={format}
            onChange={(e) => {
              const val = e.target.value;
              setFormat(val);
              void fetchList({ format: val, page: 1 });
            }}
            className="sm:w-36"
          >
            <option value="all">All formats</option>
            <option value="jpg">JPG</option>
            <option value="jpeg">JPEG</option>
            <option value="png">PNG</option>
            <option value="webp">WebP</option>
            <option value="avif">AVIF</option>
          </SelectField>
          <Button type="submit" variant="outline" disabled={loading}>
            Filter
          </Button>
        </form>

        {canWrite && (
          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="sr-only"
              aria-label="Upload image file"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadStage !== null}
            >
              {uploadStage ? STAGE_LABEL[uploadStage] : "Upload image"}
            </Button>
            <p className="text-xs text-ink/65">JPG, PNG, WebP, or AVIF up to 5 MB.</p>
          </div>
        )}
      </div>

      {uploadError && (
        <div role="alert" className="border border-error/40 bg-error/5 px-4 py-3 text-sm text-error">
          {uploadError}
        </div>
      )}
      {uploadSuccess && (
        <div role="status" className="border border-olive/40 bg-olive/10 px-4 py-3 text-sm text-olive">
          {uploadSuccess}
        </div>
      )}
      {error && (
        <div role="alert" className="border border-error/40 bg-error/5 px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      {/* Grid */}
      {loading ? (
        <div className="border border-ink/20 bg-paper p-8 text-center text-sm text-ink/70">
          Loading media assets…
        </div>
      ) : data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="package" typography="sans" title="No media assets found">
            <p>
              {q.trim() || format !== "all"
                ? "Try clearing your search or format filter."
                : "Upload your first product or category image to get started."}
            </p>
          </StatePanel>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {data.items.map((asset) => (
            <button
              key={asset.publicId}
              type="button"
              onClick={() => openDetail(asset)}
              className="group flex flex-col border border-ink/20 bg-paper text-left transition-colors hover:border-olive focus-visible:outline-2 focus-visible:outline-olive"
            >
              <div className="relative aspect-square w-full overflow-hidden bg-[#efe8da]">
                <Image
                  src={asset.secureUrl}
                  alt={asset.altText || asset.providerPublicId}
                  fill
                  sizes="(min-width:1024px) 22vw, (min-width:640px) 30vw, 45vw"
                  className="object-cover"
                />
                {asset.isInUse && (
                  <span className="absolute top-2 left-2 bg-ink/85 px-2 py-0.5 text-xs font-semibold text-paper">
                    In use
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col justify-between gap-1 p-3">
                <p className="truncate text-xs font-medium text-ink">
                  {asset.altText || asset.providerPublicId}
                </p>
                <p className="text-xs text-ink/70">
                  {(asset.format ?? "img").toUpperCase()} · {asset.width ?? "?"}×{asset.height ?? "?"} · {formatBytes(asset.bytes)}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Pagination */}
      {data.totalPages > 1 && (
        <div className="flex items-center justify-between border border-ink/20 bg-paper px-4 py-3 text-sm">
          <span className="text-ink/75">
            Page {data.page} of {data.totalPages} ({data.total} assets)
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={data.page <= 1 || loading}
              onClick={() => void fetchList({ page: data.page - 1 })}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={data.page >= data.totalPages || loading}
              onClick={() => void fetchList({ page: data.page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Detail / Edit Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Media Asset Details"
        maxWidthClass="max-w-2xl"
        typography="sans"
      >
        {selected && (
          <div className="space-y-5">
            <div className="relative aspect-video w-full overflow-hidden border border-ink/15 bg-[#efe8da]">
              <Image
                src={selected.secureUrl}
                alt={selected.altText || selected.providerPublicId}
                fill
                sizes="(min-width:640px) 600px, 90vw"
                className="object-contain"
              />
            </div>

            <dl className="grid grid-cols-2 gap-3 border border-ink/15 bg-paper p-3 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-ink/60">Format</dt>
                <dd className="font-medium uppercase">{selected.format ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-ink/60">Dimensions</dt>
                <dd className="font-medium">
                  {selected.width ?? "?"} × {selected.height ?? "?"} px
                </dd>
              </div>
              <div>
                <dt className="text-ink/60">File size</dt>
                <dd className="font-medium">{formatBytes(selected.bytes)}</dd>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <dt className="text-ink/60">Cloudinary Public ID</dt>
                <dd className="break-all font-mono text-xs">{selected.providerPublicId}</dd>
              </div>
              <div>
                <dt className="text-ink/60">Uploaded</dt>
                <dd className="font-medium">{new Date(selected.createdAt).toLocaleDateString("en-IN")}</dd>
              </div>
              <div className="col-span-1 sm:col-span-2">
                <dt className="text-ink/60">Usage</dt>
                <dd className="font-medium">
                  {selected.productUsageCount} product(s), {selected.categoryUsageCount} category(ies)
                  {(selected.cmsUsageCount ?? 0) > 0 ? `, ${selected.cmsUsageCount} CMS/site reference(s)` : ""}
                </dd>
              </div>
            </dl>

            {detailError && (
              <div role="alert" className="border border-error/40 bg-error/5 px-3 py-2 text-sm text-error">
                {detailError}
              </div>
            )}
            {detailSuccess && (
              <div role="status" className="border border-olive/40 bg-olive/10 px-3 py-2 text-sm text-olive">
                {detailSuccess}
              </div>
            )}

            <form onSubmit={handleSaveAltText} className="space-y-3">
              <TextField
                id="detail-alt-text"
                label="Alt text"
                value={editAltText}
                onChange={(e) => setEditAltText(e.target.value)}
                disabled={!canWrite || savingAlt}
                hint="Descriptive text for accessibility and SEO."
              />
              {canWrite && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <Button type="submit" disabled={savingAlt}>
                    {savingAlt ? "Saving…" : "Save metadata"}
                  </Button>

                  {selected.isInUse ? (
                    <span className="text-xs font-medium text-ink/70">
                      Deletion blocked while referenced by:{" "}
                      {selected.referenceCategories?.length
                        ? selected.referenceCategories.join(", ")
                        : "products or categories"}
                      .
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setConfirmDelete(selected)}
                      className="border-error/50 text-error hover:bg-error/10"
                    >
                      Delete asset
                    </Button>
                  )}
                </div>
              )}
            </form>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete media asset?"
        description="This removes the asset from the Media Library and schedules it for deletion from Cloudinary. This action cannot be undone."
        confirmLabel={deleting ? "Deleting…" : "Delete asset"}
        busy={deleting}
        typography="sans"
      />
    </div>
  );
}
