"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/modal";
import type { MediaAssetDto, MediaListResult } from "../service";
import { formatBytes, uploadImageToCloudinaryAndRegister, type UploadStage } from "../upload-client";

type MediaPickerModalProps = {
  open: boolean;
  onClose: () => void;
  onSelect: (asset: MediaAssetDto) => void;
  selectedAssetIds?: string[];
  canUpload?: boolean;
  title?: string;
};

export default function MediaPickerModal({
  open,
  onClose,
  onSelect,
  selectedAssetIds = [],
  canUpload = false,
  title = "Select Media Asset",
}: MediaPickerModalProps) {
  const [data, setData] = useState<MediaListResult | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function loadMedia(query = q, page = 1) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "12",
      });
      if (query.trim()) params.set("q", query.trim());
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

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const params = new URLSearchParams({
      page: "1",
      pageSize: "12",
    });
    if (q.trim()) params.set("q", q.trim());

    fetch(`/api/admin/media?${params.toString()}`)
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error?.message ?? "Could not load media assets.");
          return;
        }
        setError(null);
        setData(json as MediaListResult);
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading media assets.");
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleUpload(file: File | undefined) {
    if (!file || !canUpload) return;
    setUploadError(null);
    try {
      const asset = await uploadImageToCloudinaryAndRegister(file, {
        onStage: (stage) => setUploadStage(stage),
      });
      onSelect(asset);
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploadStage(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const selectedSet = new Set(selectedAssetIds);

  return (
    <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-3xl">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div
            className="flex flex-1 gap-2"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                void loadMedia(q, 1);
              }
            }}
          >
            <TextField
              id="picker-search"
              label="Search media"
              placeholder="Search by public ID or alt text…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="flex-1"
            />
            <div className="self-end">
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => void loadMedia(q, 1)}
              >
                Search
              </Button>
            </div>
          </div>

          {canUpload && (
            <div className="self-end">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                className="sr-only"
                aria-label="Upload new image"
                onChange={(e) => void handleUpload(e.target.files?.[0])}
              />
              <Button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadStage !== null}
              >
                {uploadStage ? "Uploading…" : "Upload new"}
              </Button>
            </div>
          )}
        </div>

        {uploadError && (
          <div role="alert" className="border border-error/40 bg-error/5 px-3 py-2 text-sm text-error">
            {uploadError}
          </div>
        )}
        {error && (
          <div role="alert" className="border border-error/40 bg-error/5 px-3 py-2 text-sm text-error">
            {error}
          </div>
        )}

        {loading && !data ? (
          <p className="py-8 text-center text-sm text-ink/70">Loading media library…</p>
        ) : !data || data.items.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink/70">
            No registered media assets match your search.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {data.items.map((asset) => {
              const isSelected = selectedSet.has(asset.publicId);
              return (
                <button
                  key={asset.publicId}
                  type="button"
                  onClick={() => {
                    onSelect(asset);
                    onClose();
                  }}
                  aria-pressed={isSelected}
                  className={`flex flex-col border text-left transition-colors ${
                    isSelected
                      ? "border-olive ring-2 ring-olive"
                      : "border-ink/20 hover:border-olive"
                  }`}
                >
                  <div className="relative aspect-square w-full overflow-hidden bg-[#efe8da]">
                    <Image
                      src={asset.secureUrl}
                      alt={asset.altText || asset.providerPublicId}
                      fill
                      sizes="180px"
                      className="object-cover"
                    />
                    {isSelected && (
                      <span className="absolute top-1.5 right-1.5 bg-olive px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                        Selected
                      </span>
                    )}
                  </div>
                  <div className="p-2">
                    <p className="truncate text-xs font-medium text-ink">
                      {asset.altText || asset.providerPublicId}
                    </p>
                    <p className="text-[11px] text-ink/65">
                      {asset.width ?? "?"}×{asset.height ?? "?"} · {formatBytes(asset.bytes)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-ink/15 pt-3 text-xs">
            <span className="text-ink/70">
              Page {data.page} of {data.totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={data.page <= 1 || loading}
                onClick={() => void loadMedia(q, data.page - 1)}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={data.page >= data.totalPages || loading}
                onClick={() => void loadMedia(q, data.page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
