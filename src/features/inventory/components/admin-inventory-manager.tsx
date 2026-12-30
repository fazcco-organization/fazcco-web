"use client";

import { useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge, { type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/fields";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import type {
  AdminInventoryItemDto,
  AdminInventoryListResult,
  InventoryMovementsResult,
  InventoryStockStatus,
} from "../admin-service";

function stockBadgeTone(status: InventoryStockStatus): BadgeTone {
  switch (status) {
    case "in_stock":
      return "success";
    case "low_stock":
      return "gold";
    default:
      return "error";
  }
}

function stockBadgeLabel(status: InventoryStockStatus): string {
  switch (status) {
    case "in_stock":
      return "In stock";
    case "low_stock":
      return "Low stock";
    default:
      return "Out of stock";
  }
}

function formatDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatReasonLabel(reason: string): string {
  return reason.replaceAll("_", " ");
}

export default function AdminInventoryManager({
  initialData,
  canWrite,
}: {
  initialData: AdminInventoryListResult;
  canWrite: boolean;
}) {
  const [data, setData] = useState<AdminInventoryListResult>(initialData);
  const [query, setQuery] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | InventoryStockStatus>("all");
  const [sort, setSort] = useState<"updated_desc" | "available_asc" | "available_desc" | "sku_asc">("updated_desc");
  const [loading, setLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Adjust modal
  const [adjustTarget, setAdjustTarget] = useState<AdminInventoryItemDto | null>(null);
  const [adjMode, setAdjMode] = useState<"increase" | "decrease" | "set">("increase");
  const [adjQuantity, setAdjQuantity] = useState("1");
  const [adjReason, setAdjReason] = useState<"initial_stock" | "manual_increase" | "manual_decrease" | "manual_correction">("manual_increase");
  const [adjNote, setAdjNote] = useState("");
  const [adjError, setAdjError] = useState<string | null>(null);
  const [adjBusy, setAdjBusy] = useState(false);
  const [confirmAdjustOpen, setConfirmAdjustOpen] = useState(false);

  // Threshold modal
  const [threshTarget, setThreshTarget] = useState<AdminInventoryItemDto | null>(null);
  const [threshValue, setThreshValue] = useState("5");
  const [threshError, setThreshError] = useState<string | null>(null);
  const [threshBusy, setThreshBusy] = useState(false);

  // History modal
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyData, setHistoryData] = useState<InventoryMovementsResult | null>(null);
  const [historyGroup, setHistoryGroup] = useState<"all" | "manual" | "orders">("all");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyVariantId, setHistoryVariantId] = useState<string | null>(null);

  async function fetchInventory(
    nextQuery = query,
    nextStock = stockFilter,
    nextSort = sort,
    nextPage = 1,
  ) {
    setLoading(true);
    setBannerError(null);
    try {
      const sp = new URLSearchParams();
      if (nextQuery.trim()) sp.set("q", nextQuery.trim());
      if (nextStock !== "all") sp.set("stockStatus", nextStock);
      if (nextSort !== "updated_desc") sp.set("sort", nextSort);
      if (nextPage > 1) sp.set("page", String(nextPage));

      const res = await fetch(`/api/admin/inventory?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to load inventory.");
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
    void fetchInventory(query, stockFilter, sort, 1);
  }

  function openAdjustModal(item: AdminInventoryItemDto) {
    setAdjustTarget(item);
    setAdjMode("increase");
    setAdjQuantity("1");
    setAdjReason(item.onHand === 0 ? "initial_stock" : "manual_increase");
    setAdjNote("");
    setAdjError(null);
    setConfirmAdjustOpen(false);
  }

  function computePreviewOnHand(): number | null {
    if (!adjustTarget) return null;
    const qty = Number.parseInt(adjQuantity, 10);
    if (!Number.isFinite(qty) || qty < 0) return null;
    if (adjMode === "increase") return adjustTarget.onHand + qty;
    if (adjMode === "decrease") return adjustTarget.onHand - qty;
    return qty;
  }

  function handleAdjustSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!adjustTarget || adjBusy) return;

    setAdjError(null);
    const qty = Number.parseInt(adjQuantity, 10);
    if (!Number.isInteger(qty) || qty < 0 || ((adjMode === "increase" || adjMode === "decrease") && qty < 1)) {
      setAdjError("Enter a valid whole number quantity.");
      return;
    }
    if (adjNote.trim().length < 3) {
      setAdjError("Please enter a brief note (at least 3 characters) explaining this adjustment.");
      return;
    }

    const previewOnHand = computePreviewOnHand();
    if (previewOnHand !== null && previewOnHand < adjustTarget.reserved) {
      setAdjError(
        `Resulting on-hand (${previewOnHand}) cannot be less than reserved (${adjustTarget.reserved}).`,
      );
      return;
    }
    if (previewOnHand === adjustTarget.onHand) {
      setAdjError("Resulting on-hand quantity is unchanged.");
      return;
    }

    if (adjMode === "decrease" || adjMode === "set") {
      setConfirmAdjustOpen(true);
      return;
    }

    void executeAdjustment();
  }

  async function executeAdjustment() {
    if (!adjustTarget || adjBusy) return;
    setAdjBusy(true);
    setAdjError(null);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const res = await fetch(`/api/admin/inventory/${adjustTarget.variantPublicId}/adjust`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: adjMode,
          quantity: Number.parseInt(adjQuantity, 10),
          reason: adjReason,
          note: adjNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setConfirmAdjustOpen(false);
        setAdjError(json.error?.message ?? "Could not adjust stock.");
        return;
      }

      const updated = json.inventory;
      setConfirmAdjustOpen(false);
      setAdjustTarget(null);
      setBannerSuccess(
        `Updated ${adjustTarget.sku}: on-hand ${updated.onHand}, reserved ${updated.reserved}, available ${updated.available}.`,
      );
      await fetchInventory(query, stockFilter, sort, data.page);
    } catch {
      setConfirmAdjustOpen(false);
      setAdjError("Unable to reach the server. Please try again.");
    } finally {
      setAdjBusy(false);
    }
  }

  function openThresholdModal(item: AdminInventoryItemDto) {
    setThreshTarget(item);
    setThreshValue(String(item.lowStockThreshold));
    setThreshError(null);
  }

  async function handleThresholdSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!threshTarget || threshBusy) return;

    const val = Number.parseInt(threshValue, 10);
    if (!Number.isInteger(val) || val < 0 || val > 10_000) {
      setThreshError("Threshold must be a whole number between 0 and 10,000.");
      return;
    }

    setThreshBusy(true);
    setThreshError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch(`/api/admin/inventory/${threshTarget.variantPublicId}/threshold`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lowStockThreshold: val }),
      });
      const json = await res.json();
      if (!res.ok) {
        setThreshError(json.error?.message ?? "Could not update threshold.");
        return;
      }
      setBannerSuccess(`Updated low-stock threshold for ${threshTarget.sku} to ${val}.`);
      setThreshTarget(null);
      await fetchInventory(query, stockFilter, sort, data.page);
    } catch {
      setThreshError("Unable to reach the server. Please try again.");
    } finally {
      setThreshBusy(false);
    }
  }

  async function loadHistory(variantPublicId: string, nextGroup = historyGroup, nextPage = 1) {
    setHistoryOpen(true);
    setHistoryVariantId(variantPublicId);
    setHistoryLoading(true);
    setHistoryError(null);

    try {
      const sp = new URLSearchParams();
      if (nextGroup !== "all") sp.set("reasonGroup", nextGroup);
      if (nextPage > 1) sp.set("page", String(nextPage));

      const res = await fetch(`/api/admin/inventory/${variantPublicId}/movements?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setHistoryError(json.error?.message ?? "Could not load movement history.");
        return;
      }
      setHistoryData(json);
    } catch {
      setHistoryError("Unable to reach the server. Please try again.");
    } finally {
      setHistoryLoading(false);
    }
  }

  const overviewCards = [
    { label: "Tracked variants", value: String(data.overview.trackedVariants) },
    { label: "On-hand units", value: String(data.overview.totalOnHand) },
    { label: "Reserved units", value: String(data.overview.totalReserved) },
    { label: "Available units", value: String(data.overview.totalAvailable) },
    { label: "Low-stock variants", value: String(data.overview.lowStockVariants) },
    { label: "Out-of-stock variants", value: String(data.overview.outOfStockVariants) },
  ];

  const previewOnHand = computePreviewOnHand();
  const previewAvailable =
    adjustTarget && previewOnHand !== null ? Math.max(0, previewOnHand - adjustTarget.reserved) : null;

  return (
    <div className="space-y-6">
      {/* Overview KPIs */}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {overviewCards.map((c) => (
          <li key={c.label} className="min-w-0 border border-ink/20 bg-paper p-4">
            <p className={adminType.metricLabel}>{c.label}</p>
            <p className={`mt-2 ${adminType.metricValue}`}>{c.value}</p>
          </li>
        ))}
      </ul>

      {/* Toolbar */}
      <form
        onSubmit={handleFilterSubmit}
        className="grid gap-3 border border-ink/20 bg-paper p-4 sm:grid-cols-2 lg:flex lg:items-end"
      >
        <TextField
          id="inv-search"
          label="Search inventory"
          placeholder="Product, variant, or SKU"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="lg:max-w-xs lg:flex-1"
        />
        <SelectField
          id="inv-status"
          label="Stock status"
          value={stockFilter}
          onChange={(e) => {
            const next = e.target.value as "all" | InventoryStockStatus;
            setStockFilter(next);
            setBannerSuccess(null);
            void fetchInventory(query, next, sort, 1);
          }}
          className="lg:w-44"
        >
          <option value="all">All</option>
          <option value="in_stock">In stock</option>
          <option value="low_stock">Low stock</option>
          <option value="out_of_stock">Out of stock</option>
        </SelectField>
        <SelectField
          id="inv-sort"
          label="Sort by"
          value={sort}
          onChange={(e) => {
            const next = e.target.value as "updated_desc" | "available_asc" | "available_desc" | "sku_asc";
            setSort(next);
            void fetchInventory(query, stockFilter, next, 1);
          }}
          className="lg:w-48"
        >
          <option value="updated_desc">Recently updated</option>
          <option value="available_asc">Lowest available</option>
          <option value="available_desc">Highest available</option>
          <option value="sku_asc">SKU (A–Z)</option>
        </SelectField>
        <Button type="submit" variant="outline" disabled={loading}>
          {loading ? "Loading…" : "Filter"}
        </Button>
      </form>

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
          <StatePanel icon="package" typography="sans" title="No inventory records found" className="py-10">
            <p>
              {query.trim() || stockFilter !== "all"
                ? "Try clearing your search or stock filter."
                : "Inventory rows are created automatically when products and variants are added."}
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
                  <th className="whitespace-nowrap px-4 py-3">Product / Variant</th>
                  <th className="whitespace-nowrap px-4 py-3">SKU</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">On Hand</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Reserved</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Available</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Threshold</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((item) => (
                  <tr key={item.variantPublicId}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{item.productName}</p>
                      <p className="text-xs text-ink/75">{item.variantLabel}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{item.sku}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{item.onHand}</td>
                    <td className="px-4 py-3 text-right text-ink/80 tabular-nums">{item.reserved}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{item.available}</td>
                    <td className="px-4 py-3 text-right text-ink/80 tabular-nums">{item.lowStockThreshold}</td>
                    <td className="px-4 py-3">
                      <Badge tone={stockBadgeTone(item.stockStatus)} uppercase={false}>{stockBadgeLabel(item.stockStatus)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setHistoryGroup("all");
                            void loadHistory(item.variantPublicId, "all", 1);
                          }}
                          className="min-h-9 border border-ink/25 px-3 py-1 text-xs font-semibold hover:bg-ink/10"
                        >
                          History
                        </button>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => openAdjustModal(item)}
                              className="min-h-9 border border-olive/35 px-3 py-1 text-xs font-semibold hover:bg-olive hover:text-white"
                            >
                              Adjust
                            </button>
                            <button
                              type="button"
                              onClick={() => openThresholdModal(item)}
                              className="min-h-9 border border-ink/25 px-3 py-1 text-xs font-semibold hover:bg-ink/10"
                            >
                              Threshold
                            </button>
                          </>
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
              <li key={item.variantPublicId} className="border border-ink/20 bg-paper p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{item.productName}</p>
                    <p className="text-xs text-ink/75">
                      {item.variantLabel} · <span className="font-mono">{item.sku}</span>
                    </p>
                  </div>
                  <Badge tone={stockBadgeTone(item.stockStatus)} uppercase={false}>{stockBadgeLabel(item.stockStatus)}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink/85">
                  <span className="tabular-nums">On hand: {item.onHand}</span>
                  <span className="tabular-nums">Reserved: {item.reserved}</span>
                  <span className="tabular-nums font-semibold">Available: {item.available}</span>
                  <span className="tabular-nums">Threshold: {item.lowStockThreshold}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    variant="quiet"
                    onClick={() => {
                      setHistoryGroup("all");
                      void loadHistory(item.variantPublicId, "all", 1);
                    }}
                    className="min-h-10 px-3 py-2 text-xs"
                  >
                    History
                  </Button>
                  {canWrite && (
                    <>
                      <Button
                        variant="outline"
                        onClick={() => openAdjustModal(item)}
                        className="min-h-10 px-3 py-2 text-xs"
                      >
                        Adjust
                      </Button>
                      <Button
                        variant="quiet"
                        onClick={() => openThresholdModal(item)}
                        className="min-h-10 px-3 py-2 text-xs"
                      >
                        Threshold
                      </Button>
                    </>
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
                  onClick={() => void fetchInventory(query, stockFilter, sort, data.page - 1)}
                  className="min-h-10 px-4 py-2 text-xs"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={data.page >= data.totalPages || loading}
                  onClick={() => void fetchInventory(query, stockFilter, sort, data.page + 1)}
                  className="min-h-10 px-4 py-2 text-xs"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Adjust Stock Modal */}
      {canWrite && (
        <Modal
          open={Boolean(adjustTarget)}
          onClose={() => !adjBusy && setAdjustTarget(null)}
          title={adjustTarget ? `Adjust Stock — ${adjustTarget.sku}` : "Adjust Stock"}
          maxWidthClass="max-w-lg"
          typography="sans"
        >
          {adjustTarget && (
            <form onSubmit={handleAdjustSubmit} noValidate className="grid gap-4">
              <div className="grid grid-cols-3 gap-2 border border-ink/15 bg-linen/60 p-3 text-center">
                <div>
                  <p className={adminType.metricLabel}>On Hand</p>
                  <p className={`mt-1 ${adminType.metricValueCompact}`}>{adjustTarget.onHand}</p>
                </div>
                <div>
                  <p className={adminType.metricLabel}>Reserved</p>
                  <p className={`mt-1 ${adminType.metricValueCompact}`}>{adjustTarget.reserved}</p>
                </div>
                <div>
                  <p className={adminType.metricLabel}>Available</p>
                  <p className={`mt-1 ${adminType.metricValueCompact}`}>{adjustTarget.available}</p>
                </div>
              </div>

              {adjError && (
                <p role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
                  {adjError}
                </p>
              )}

              <SelectField
                id="adj-mode"
                label="Adjustment mode"
                required
                value={adjMode}
                disabled={adjBusy}
                onChange={(e) => {
                  const next = e.target.value as "increase" | "decrease" | "set";
                  setAdjMode(next);
                  if (next === "increase") setAdjReason("manual_increase");
                  else if (next === "decrease") setAdjReason("manual_decrease");
                  else setAdjReason("manual_correction");
                }}
              >
                <option value="increase">Increase (+)</option>
                <option value="decrease">Decrease (−)</option>
                <option value="set">Set exact on-hand quantity</option>
              </SelectField>

              <TextField
                id="adj-qty"
                label={adjMode === "set" ? "New exact on-hand quantity" : "Quantity"}
                type="number"
                min={adjMode === "set" ? 0 : 1}
                required
                value={adjQuantity}
                disabled={adjBusy}
                onChange={(e) => setAdjQuantity(e.target.value)}
              />

              <SelectField
                id="adj-reason"
                label="Reason"
                required
                value={adjReason}
                disabled={adjBusy}
                onChange={(e) =>
                  setAdjReason(
                    e.target.value as "initial_stock" | "manual_increase" | "manual_decrease" | "manual_correction",
                  )
                }
              >
                <option value="initial_stock">Initial stock</option>
                <option value="manual_increase">Manual increase</option>
                <option value="manual_decrease">Manual decrease</option>
                <option value="manual_correction">Manual correction / stock count</option>
              </SelectField>

              <TextField
                id="adj-note"
                label="Note"
                hint="Required (3–255 characters), e.g. Supplier batch #14"
                required
                value={adjNote}
                disabled={adjBusy}
                onChange={(e) => setAdjNote(e.target.value)}
              />

              {previewOnHand !== null && (
                <p className="border border-ink/15 bg-stone px-3 py-2 text-xs">
                  Resulting preview: On-hand <strong className="tabular-nums">{previewOnHand}</strong> · Available{" "}
                  <strong className="tabular-nums">{previewAvailable}</strong>
                </p>
              )}

              <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setAdjustTarget(null)} disabled={adjBusy}>
                  Cancel
                </Button>
                <Button type="submit" disabled={adjBusy}>
                  {adjBusy ? "Saving…" : "Apply adjustment"}
                </Button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {canWrite && (
        <ConfirmDialog
          open={confirmAdjustOpen}
          onClose={() => !adjBusy && setConfirmAdjustOpen(false)}
          onConfirm={() => void executeAdjustment()}
          title="Confirm stock adjustment?"
          description={
            adjustTarget && previewOnHand !== null
              ? `Update ${adjustTarget.sku} on-hand stock from ${adjustTarget.onHand} to ${previewOnHand} (reserved remains ${adjustTarget.reserved})?`
              : "Confirm this stock adjustment?"
          }
          confirmLabel="Confirm adjustment"
          busy={adjBusy}
          typography="sans"
        />
      )}

      {/* Threshold Modal */}
      {canWrite && (
        <Modal
          open={Boolean(threshTarget)}
          onClose={() => !threshBusy && setThreshTarget(null)}
          title={threshTarget ? `Low-Stock Threshold — ${threshTarget.sku}` : "Low-Stock Threshold"}
          maxWidthClass="max-w-md"
          typography="sans"
        >
          <form onSubmit={handleThresholdSubmit} noValidate className="grid gap-4">
            {threshError && (
              <p role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
                {threshError}
              </p>
            )}
            <TextField
              id="thresh-val"
              label="Low-stock threshold"
              type="number"
              min={0}
              max={10000}
              required
              value={threshValue}
              disabled={threshBusy}
              onChange={(e) => setThreshValue(e.target.value)}
            />
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setThreshTarget(null)} disabled={threshBusy}>
                Cancel
              </Button>
              <Button type="submit" disabled={threshBusy}>
                {threshBusy ? "Saving…" : "Save threshold"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Movement History Modal */}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title={historyData ? `Movements — ${historyData.sku}` : "Movement History"}
        maxWidthClass="max-w-2xl"
        typography="sans"
      >
        <div className="space-y-4">
          {historyData && (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-ink/15 bg-linen/60 p-3 text-xs">
              <div>
                <p className="font-semibold text-sm">{historyData.productName}</p>
                <p className="text-ink/75">{historyData.variantLabel}</p>
              </div>
              <div className="flex gap-4 tabular-nums">
                <span>On hand: {historyData.onHand}</span>
                <span>Reserved: {historyData.reserved}</span>
                <span className="font-semibold">Available: {historyData.available}</span>
              </div>
            </div>
          )}

          <SelectField
            id="hist-group"
            label="Filter movements"
            value={historyGroup}
            onChange={(e) => {
              const next = e.target.value as "all" | "manual" | "orders";
              setHistoryGroup(next);
              if (historyVariantId) void loadHistory(historyVariantId, next, 1);
            }}
            className="sm:max-w-xs"
          >
            <option value="all">All movements</option>
            <option value="manual">Manual adjustments</option>
            <option value="orders">Order reservations &amp; releases</option>
          </SelectField>

          {historyError && (
            <p role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
              {historyError}
            </p>
          )}

          {historyLoading ? (
            <p className="py-6 text-center text-sm text-ink/70">Loading movement history…</p>
          ) : !historyData || historyData.items.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink/70">No inventory movements recorded yet.</p>
          ) : (
            <>
              <ul className="divide-y divide-ink/15 border border-ink/15">
                {historyData.items.map((m) => (
                  <li key={m.id} className="p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge tone={m.category === "manual" ? "olive" : "gold"} uppercase={false}>
                          {m.category === "manual" ? "Manual" : "Order"}
                        </Badge>
                        <span className="font-semibold capitalize">{formatReasonLabel(m.reason)}</span>
                      </div>
                      <span
                        className={`text-base font-semibold tabular-nums ${
                          m.delta >= 0 ? "text-success" : "text-error"
                        }`}
                      >
                        {m.delta >= 0 ? `+${m.delta}` : m.delta}
                      </span>
                    </div>
                    {m.note && <p className="mt-1 text-xs text-ink/85">{m.note}</p>}
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink/65">
                      <span>{formatDateTime(m.createdAt)}</span>
                      {m.actorAdminName && <span>By: {m.actorAdminName}</span>}
                      {m.referenceType && (
                        <span>
                          Ref: {m.referenceType}
                          {m.referenceId ? ` (${m.referenceId})` : ""}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              {historyData.totalPages > 1 && historyVariantId && (
                <div className="flex items-center justify-between text-xs">
                  <span>
                    Page {historyData.page} of {historyData.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      disabled={historyData.page <= 1}
                      onClick={() => void loadHistory(historyVariantId, historyGroup, historyData.page - 1)}
                      className="min-h-9 px-3 py-1 text-xs"
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      disabled={historyData.page >= historyData.totalPages}
                      onClick={() => void loadHistory(historyVariantId, historyGroup, historyData.page + 1)}
                      className="min-h-9 px-3 py-1 text-xs"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
