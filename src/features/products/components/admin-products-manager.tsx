"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge, { type BadgeTone } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/fields";
import { ConfirmDialog } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import { formatMoney } from "@/lib/money";
import type { AdminProductListItem, AdminProductListResult, ProductStatus } from "../admin-service";

function statusTone(status: ProductStatus): BadgeTone {
  switch (status) {
    case "active":
      return "success";
    case "archived":
      return "neutral";
    default:
      return "gold";
  }
}

function formatPriceRange(item: AdminProductListItem): string {
  if (item.minEffectivePricePaise === null) return "—";
  if (item.maxEffectivePricePaise === null || item.minEffectivePricePaise === item.maxEffectivePricePaise) {
    return formatMoney(item.minEffectivePricePaise);
  }
  return `${formatMoney(item.minEffectivePricePaise)} – ${formatMoney(item.maxEffectivePricePaise)}`;
}

export default function AdminProductsManager({
  initialData,
  categoryOptions,
  canWrite,
}: {
  initialData: AdminProductListResult;
  categoryOptions: { publicId: string; name: string }[];
  canWrite: boolean;
}) {
  const [data, setData] = useState<AdminProductListResult>(initialData);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ProductStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AdminProductListItem | null>(null);
  const [archiving, setArchiving] = useState(false);

  async function fetchProducts(
    nextQuery = query,
    nextStatus = statusFilter,
    nextCategory = categoryFilter,
    nextPage = 1,
  ) {
    setLoading(true);
    setBannerError(null);
    try {
      const sp = new URLSearchParams();
      if (nextQuery.trim()) sp.set("q", nextQuery.trim());
      if (nextStatus !== "all") sp.set("status", nextStatus);
      if (nextCategory) sp.set("category", nextCategory);
      if (nextPage > 1) sp.set("page", String(nextPage));

      const res = await fetch(`/api/admin/products?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to load products.");
        return;
      }
      setData(json);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleFilterSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBannerSuccess(null);
    void fetchProducts(query, statusFilter, categoryFilter, 1);
  }

  async function handleConfirmArchive() {
    if (!archiveTarget || archiving) return;
    setArchiving(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const res = await fetch(`/api/admin/products/${archiveTarget.publicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "archived" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Could not archive product.");
        return;
      }
      setBannerSuccess(`Archived "${archiveTarget.name}".`);
      setArchiveTarget(null);
      await fetchProducts(query, statusFilter, categoryFilter, data.page);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setArchiving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-4 border border-ink/20 bg-paper p-4 lg:flex-row lg:items-end lg:justify-between">
        <form onSubmit={handleFilterSubmit} className="grid flex-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end">
          <TextField
            id="prod-search"
            label="Search products"
            placeholder="Name, slug, or SKU"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="lg:max-w-xs lg:flex-1"
          />
          <SelectField
            id="prod-status"
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value as "all" | ProductStatus;
              setStatusFilter(next);
              setBannerSuccess(null);
              void fetchProducts(query, next, categoryFilter, 1);
            }}
            className="lg:w-36"
          >
            <option value="all">All</option>
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </SelectField>
          <SelectField
            id="prod-category"
            label="Category"
            value={categoryFilter}
            onChange={(e) => {
              const next = e.target.value;
              setCategoryFilter(next);
              setBannerSuccess(null);
              void fetchProducts(query, statusFilter, next, 1);
            }}
            className="lg:w-48"
          >
            <option value="">All categories</option>
            {categoryOptions.map((cat) => (
              <option key={cat.publicId} value={cat.publicId}>
                {cat.name}
              </option>
            ))}
          </SelectField>
          <Button type="submit" variant="outline" disabled={loading}>
            {loading ? "Loading…" : "Filter"}
          </Button>
        </form>

        {canWrite && (
          <LinkButton href="/admin/products/new" className="shrink-0">
            New product
          </LinkButton>
        )}
      </div>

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

      {data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel
            icon="package"
            typography="sans"
            title="No products found"
            action={canWrite && !query.trim() && statusFilter === "all" && !categoryFilter ? { href: "/admin/products/new", label: "Create product" } : undefined}
            className="py-10"
          >
            <p>
              {query.trim() || statusFilter !== "all" || categoryFilter
                ? "Try clearing your search or filters."
                : "Create your first product with pricing and variants to build the catalogue."}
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
                  <th className="whitespace-nowrap px-4 py-3">Product</th>
                  <th className="whitespace-nowrap px-4 py-3">Category</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Price</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Variants</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Stock</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((item) => (
                  <tr key={item.publicId}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {item.imageUrl ? (
                          <Image
                            src={item.imageUrl}
                            alt={item.name}
                            width={40}
                            height={40}
                            className="size-10 shrink-0 border border-ink/15 object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: item.tint }}
                            className="grid size-10 shrink-0 place-items-center border border-ink/15 text-xs font-semibold text-ink"
                          >
                            {item.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Link href={`/admin/products/${item.publicId}`} className="font-semibold hover:underline">
                              {item.name}
                            </Link>
                            {item.isFeatured && <Badge tone="stone" uppercase={false}>Featured</Badge>}
                          </div>
                          <p className="font-mono text-xs text-ink/70">{item.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ink/85">{item.primaryCategoryName ?? "Unassigned"}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatPriceRange(item)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {item.activeVariantCount} / {item.variantCount} active
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{item.totalAvailableStock}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(item.status)} uppercase={false} className="capitalize">{item.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <Link
                          href={`/admin/products/${item.publicId}`}
                          className="inline-flex min-h-9 items-center border border-olive/35 px-3 py-1 text-xs font-semibold hover:bg-olive hover:text-white"
                        >
                          {canWrite ? "Edit" : "View"}
                        </Link>
                        {canWrite && item.status !== "archived" && (
                          <button
                            type="button"
                            onClick={() => setArchiveTarget(item)}
                            className="min-h-9 border border-ink/25 px-3 py-1 text-xs font-semibold hover:bg-ink/10"
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="grid gap-3 md:hidden">
            {data.items.map((item) => (
              <li key={item.publicId} className="border border-ink/20 bg-paper p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/admin/products/${item.publicId}`} className="font-semibold hover:underline">
                      {item.name}
                    </Link>
                    <p className="font-mono text-xs text-ink/70">{item.slug}</p>
                  </div>
                  <Badge tone={statusTone(item.status)} uppercase={false} className="capitalize">{item.status}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink/80">
                  <span>Category: {item.primaryCategoryName ?? "Unassigned"}</span>
                  <span className="tabular-nums">Price: {formatPriceRange(item)}</span>
                  <span className="tabular-nums">
                    Variants: {item.activeVariantCount}/{item.variantCount} active
                  </span>
                  <span className="tabular-nums">Available stock: {item.totalAvailableStock}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <LinkButton
                    href={`/admin/products/${item.publicId}`}
                    variant="outline"
                    className="min-h-10 px-3 py-2 text-xs"
                  >
                    {canWrite ? "Edit" : "View"}
                  </LinkButton>
                  {canWrite && item.status !== "archived" && (
                    <Button
                      variant="quiet"
                      onClick={() => setArchiveTarget(item)}
                      className="min-h-10 px-3 py-2 text-xs"
                    >
                      Archive
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {data.totalPages > 1 && (
            <div className="flex items-center justify-between border border-ink/20 bg-paper px-4 py-3 text-sm">
              <span>
                Page {data.page} of {data.totalPages} ({data.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={data.page <= 1 || loading}
                  onClick={() => void fetchProducts(query, statusFilter, categoryFilter, data.page - 1)}
                  className="min-h-10 px-4 py-2 text-xs"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={data.page >= data.totalPages || loading}
                  onClick={() => void fetchProducts(query, statusFilter, categoryFilter, data.page + 1)}
                  className="min-h-10 px-4 py-2 text-xs"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {canWrite && (
        <ConfirmDialog
          open={Boolean(archiveTarget)}
          onClose={() => !archiving && setArchiveTarget(null)}
          onConfirm={() => void handleConfirmArchive()}
          title="Archive product?"
          description={`"${archiveTarget?.name}" will be hidden from the storefront while preserving order and inventory history.`}
          confirmLabel="Archive"
          busy={archiving}
          typography="sans"
        />
      )}
    </div>
  );
}
