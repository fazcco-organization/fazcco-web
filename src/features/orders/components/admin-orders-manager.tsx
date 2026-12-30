"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BulkActionBar, { BulkActionButton } from "@/components/shared/bulk-action-bar";
import { StatePanel } from "@/components/shared/states";
import { useBulkSelection } from "@/components/shared/use-bulk-selection";
import Badge, { type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";
import { adminType } from "@/features/admin/typography";
import { ORDER_STATUS_VALUES, PAYMENT_STATUS_VALUES, type OrderStatus, type PaymentStatus } from "@/lib/db/schema/commerce";
import { formatMoney } from "@/lib/money";
import type {
  AdminOrderDetailDto,
  AdminOrderListResult,
  AdminOrderSort,
  AdminOrderSummaryDto,
  AdminShippingSlipDto,
} from "../admin-service";
import {
  buildOrderDetailHref,
  buildOrderListApiParams,
  buildOrderListSearchParams,
  DEFAULT_ORDER_LIST_FILTERS,
  parseOrderListFiltersFromSearchParams,
  type OrderListFilters,
} from "../order-list-url";
import { formatOrderDate, formatStatusLabel, orderStatusTone, paymentStatusTone } from "./order-badges";
import OrderItemThumbnail from "./order-item-thumbnail";
import ShippingSlipsPrintSheet from "./shipping-slips-print-sheet";

const statusSelectToneClasses: Record<BadgeTone, string> = {
  neutral: "border-ink/25 bg-paper text-ink",
  olive: "border-olive bg-olive text-white",
  stone: "border-ink/20 bg-stone text-olive",
  success: "border-success/35 bg-success/15 text-success",
  error: "border-error/35 bg-error/15 text-error",
  gold: "border-gold/45 bg-gold/15 text-ink",
};

function OrderStatusControl({
  order,
  canWrite,
  busy,
  onTransition,
}: {
  order: AdminOrderSummaryDto;
  canWrite: boolean;
  busy: boolean;
  onTransition: (orderNumber: string, toStatus: OrderStatus) => void;
}) {
  const allowedNext = order.allowedNextStatuses ?? [];
  const tone = orderStatusTone(order.status);

  if (!canWrite || allowedNext.length === 0) {
    return (
      <Badge tone={tone} uppercase={false}>
        {formatStatusLabel(order.status)}
      </Badge>
    );
  }

  return (
    <select
      aria-label={`Order status for ${order.orderNumber}`}
      value={order.status}
      disabled={busy}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value as OrderStatus;
        if (next && next !== order.status) {
          onTransition(order.orderNumber, next);
        }
      }}
      className={`min-h-8 max-w-[165px] cursor-pointer border px-2 py-1 text-xs font-semibold leading-none tracking-[0.01em] focus-visible:outline-olive disabled:cursor-wait disabled:opacity-60 ${statusSelectToneClasses[tone]}`}
    >
      <option value={order.status} className="bg-paper text-ink">
        {formatStatusLabel(order.status)}
      </option>
      {allowedNext.map((status) => (
        <option key={status} value={status} className="bg-paper text-ink">
          → {formatStatusLabel(status)}
        </option>
      ))}
    </select>
  );
}

export default function AdminOrdersManager({
  initialData,
  initialFilters = DEFAULT_ORDER_LIST_FILTERS,
  initialValidationError = null,
  canWrite = false,
}: {
  initialData: AdminOrderListResult;
  initialFilters?: OrderListFilters;
  initialValidationError?: string | null;
  canWrite?: boolean;
}) {
  const [data, setData] = useState<AdminOrderListResult>(initialData);
  const [filters, setFilters] = useState<OrderListFilters>(initialFilters);
  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialValidationError);
  const [actionFeedback, setActionFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [updatingOrders, setUpdatingOrders] = useState<Set<string>>(() => new Set());
  const [printingSlips, setPrintingSlips] = useState(false);
  const [slipsToPrint, setSlipsToPrint] = useState<AdminShippingSlipDto[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filtersRef = useRef<OrderListFilters>(initialFilters);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const visibleOrderNumbers = useMemo(() => data.items.map((o) => o.orderNumber), [data.items]);
  const {
    selectedIds,
    selectedCount,
    allVisibleSelected,
    someVisibleSelected,
    isSelected,
    toggleOne,
    toggleAllVisible,
    clearSelection,
  } = useBulkSelection(visibleOrderNumbers);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  async function fetchOrders(nextFilters: OrderListFilters, historyMode: "push" | "replace" | "none" = "push") {
    if (nextFilters.dateFrom && nextFilters.dateTo && nextFilters.dateFrom > nextFilters.dateTo) {
      setError("End date must be on or after start date.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (typeof window !== "undefined" && historyMode !== "none") {
      const urlQs = buildOrderListSearchParams(nextFilters).toString();
      const targetUrl = urlQs ? `/admin/orders?${urlQs}` : "/admin/orders";
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (targetUrl !== currentUrl) {
        if (historyMode === "replace") {
          window.history.replaceState(null, "", targetUrl);
        } else {
          window.history.pushState(null, "", targetUrl);
        }
      }
    }

    setLoading(true);
    setError(null);

    try {
      const apiParams = buildOrderListApiParams(nextFilters);
      const res = await fetch(`/api/admin/orders?${apiParams.toString()}`, {
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not load orders.");
        return;
      }
      setData(json as AdminOrderListResult);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError("Unable to reach the server. Please try again.");
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    function handlePopState() {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const { filters: popped, validationError } = parseOrderListFiltersFromSearchParams(
        new URLSearchParams(window.location.search),
      );
      setFilters(popped);
      setSearchInput(popped.q);
      if (validationError) {
        setError(validationError);
        return;
      }
      void fetchOrders(popped, "none");
    }

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, []);

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      const next: OrderListFilters = {
        ...filtersRef.current,
        q: value.trim(),
        page: 1,
      };
      setFilters(next);
      void fetchOrders(next, "replace");
    }, 300);
  }

  function applyFilterChange(patch: Partial<OrderListFilters>) {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const next: OrderListFilters = {
      ...filters,
      ...patch,
      q: searchInput.trim(),
    };
    setFilters(next);
    void fetchOrders(next, "push");
  }

  function handleResetFilters() {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const reset = { ...DEFAULT_ORDER_LIST_FILTERS };
    setSearchInput("");
    setFilters(reset);
    void fetchOrders(reset, "push");
  }

  async function handleInlineStatusTransition(orderNumber: string, toStatus: OrderStatus) {
    if (updatingOrders.has(orderNumber)) return;

    setActionFeedback(null);
    setUpdatingOrders((prev) => new Set(prev).add(orderNumber));

    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ toStatus }),
      });
      const json = (await res.json()) as { order?: AdminOrderDetailDto; error?: { message?: string } };
      if (!res.ok || !json.order) {
        setActionFeedback({
          tone: "error",
          message: json.error?.message ?? `Could not update status for ${orderNumber}.`,
        });
        return;
      }

      const updated = json.order;
      setData((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.orderNumber === orderNumber
            ? {
                ...item,
                status: updated.status,
                paymentStatus: updated.paymentStatus,
                allowedNextStatuses: updated.allowedNextStatuses,
                updatedAt: updated.updatedAt,
              }
            : item,
        ),
      }));
      setActionFeedback({
        tone: "success",
        message: `Order ${orderNumber} updated to "${formatStatusLabel(updated.status)}".`,
      });
    } catch {
      setActionFeedback({
        tone: "error",
        message: `Unable to reach the server while updating ${orderNumber}.`,
      });
    } finally {
      setUpdatingOrders((prev) => {
        const next = new Set(prev);
        next.delete(orderNumber);
        return next;
      });
    }
  }

  async function handlePrintShippingSlips() {
    if (printingSlips || selectedCount === 0) return;
    setPrintingSlips(true);
    setActionFeedback(null);

    try {
      const res = await fetch("/api/admin/orders/shipping-slips", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderNumbers: selectedIds }),
      });
      const json = (await res.json()) as { slips?: AdminShippingSlipDto[]; error?: { message?: string } };
      if (!res.ok || !json.slips || json.slips.length === 0) {
        setActionFeedback({
          tone: "error",
          message: json.error?.message ?? "Could not prepare shipping slips for the selected orders.",
        });
        return;
      }
      setSlipsToPrint(json.slips);
    } catch {
      setActionFeedback({
        tone: "error",
        message: "Unable to load shipping slip details. Please try again.",
      });
    } finally {
      setPrintingSlips(false);
    }
  }

  const clearPrintSlips = useCallback(() => {
    setSlipsToPrint([]);
  }, []);

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "all" ||
    filters.paymentStatus !== "all" ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.sort !== "created_desc" ||
    filters.pageSize !== 25;

  return (
    <div className="space-y-5">
      {/* Filter & Search Bar */}
      <section aria-label="Order filters" className="border border-ink/20 bg-paper p-4 sm:p-5 print:hidden">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <TextField
            id="orders-search"
            label="Search orders"
            placeholder="Order #, customer name, or email"
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="sm:col-span-2"
          />

          <SelectField
            id="orders-status-filter"
            label="Order status"
            value={filters.status}
            onChange={(e) => applyFilterChange({ status: e.target.value as "all" | OrderStatus, page: 1 })}
          >
            <option value="all">All statuses</option>
            {ORDER_STATUS_VALUES.map((status) => (
              <option key={status} value={status}>
                {formatStatusLabel(status)}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="orders-payment-filter"
            label="Payment status"
            value={filters.paymentStatus}
            onChange={(e) => applyFilterChange({ paymentStatus: e.target.value as "all" | PaymentStatus, page: 1 })}
          >
            <option value="all">All payments</option>
            {PAYMENT_STATUS_VALUES.map((ps) => (
              <option key={ps} value={ps}>
                {formatStatusLabel(ps)}
              </option>
            ))}
          </SelectField>

          <TextField
            id="orders-date-from"
            label="From date"
            type="date"
            value={filters.dateFrom}
            onChange={(e) => applyFilterChange({ dateFrom: e.target.value, page: 1 })}
          />

          <TextField
            id="orders-date-to"
            label="To date"
            type="date"
            value={filters.dateTo}
            onChange={(e) => applyFilterChange({ dateTo: e.target.value, page: 1 })}
          />

          <SelectField
            id="orders-sort"
            label="Sort by"
            value={filters.sort}
            onChange={(e) => applyFilterChange({ sort: e.target.value as AdminOrderSort, page: 1 })}
          >
            <option value="created_desc">Newest first</option>
            <option value="created_asc">Oldest first</option>
            <option value="total_desc">Highest total</option>
            <option value="total_asc">Lowest total</option>
          </SelectField>

          <SelectField
            id="orders-page-size"
            label="Per page"
            value={String(filters.pageSize)}
            onChange={(e) => applyFilterChange({ pageSize: Number(e.target.value), page: 1 })}
          >
            <option value="10">10</option>
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
          </SelectField>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 pt-3">
          <p className={adminType.metaStrong} aria-live="polite">
            {loading ? "Loading orders…" : `${data.total} ${data.total === 1 ? "order" : "orders"} found`}
          </p>
          {hasActiveFilters && (
            <Button variant="outline" onClick={handleResetFilters} disabled={loading}>
              Reset filters
            </Button>
          )}
        </div>
      </section>

      {actionFeedback && (
        <div
          role={actionFeedback.tone === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 border px-4 py-3 text-sm font-medium print:hidden ${
            actionFeedback.tone === "error"
              ? "border-error/40 bg-error/10 text-error"
              : "border-success/35 bg-success/10 text-success"
          }`}
        >
          <span>{actionFeedback.message}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss notification"
            className="grid size-8 shrink-0 place-items-center hover:bg-ink/10"
          >
            <Icon name="close" className="size-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="border border-error/30 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Could not load orders" className="py-8">
            <p>{error}</p>
            <Button variant="outline" className="mt-4" onClick={() => void fetchOrders(filters, "none")}>
              Retry
            </Button>
          </StatePanel>
        </div>
      )}

      {!error && data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel
            icon="package"
            typography="sans"
            title={hasActiveFilters ? "No orders match your filters" : "No orders yet"}
            className="py-12"
          >
            <p>
              {hasActiveFilters
                ? "Try adjusting your search query, status, or date range."
                : "Customer and guest orders will appear here once placed."}
            </p>
            {hasActiveFilters && (
              <Button variant="outline" className="mt-4" onClick={handleResetFilters}>
                Reset filters
              </Button>
            )}
          </StatePanel>
        </div>
      ) : null}

      {!error && data.items.length > 0 && (
        <>
          <BulkActionBar
            selectedCount={selectedCount}
            onClear={clearSelection}
            actions={
              <BulkActionButton
                variant="solid"
                onClick={() => void handlePrintShippingSlips()}
                disabled={printingSlips}
              >
                <Icon name="printer" className="size-4" />
                {printingSlips ? "Preparing slips…" : "Print Shipping Slips"}
              </BulkActionButton>
            }
          />

          {/* Desktop Table */}
          <div className={`hidden overflow-x-auto border border-ink/20 bg-paper md:block ${loading ? "opacity-60" : ""}`}>
            <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
              <thead>
                <tr className={adminType.tableHeadRow}>
                  <th className="w-11 px-3 py-3 text-center">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label="Select all orders on this page"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                      className="size-4 cursor-pointer accent-olive"
                    />
                  </th>
                  <th className="whitespace-nowrap px-3 py-3">Item</th>
                  <th className="whitespace-nowrap px-3 py-3">Customer</th>
                  <th className="whitespace-nowrap px-3 py-3">Date</th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">Total</th>
                  <th className="whitespace-nowrap px-3 py-3">Payment</th>
                  <th className="whitespace-nowrap px-3 py-3">Status</th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((order) => {
                  const detailHref = buildOrderDetailHref(order.orderNumber, filters);
                  const selected = isSelected(order.orderNumber);
                  const preview = order.previewItem ?? null;
                  const extraLines = Math.max(0, (order.lineCount ?? 1) - 1);

                  return (
                    <tr
                      key={order.publicId}
                      data-selected={selected ? "true" : undefined}
                      className={selected ? "bg-olive/[0.06]" : "hover:bg-ink/[0.02]"}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Select order ${order.orderNumber}`}
                          checked={selected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleOne(order.orderNumber)}
                          className="size-4 cursor-pointer accent-olive"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <OrderItemThumbnail item={preview} size="sm" />
                          <div className="min-w-0 max-w-[200px]">
                            <p className="truncate font-medium text-ink">
                              {preview ? preview.productName : "Order items"}
                            </p>
                            <p className={`truncate ${adminType.meta}`}>
                              {preview ? `${preview.variantLabel} · ×${preview.quantity}` : order.orderNumber}
                              {extraLines > 0 && (
                                <span className="ml-1 font-medium text-olive">+{extraLines} more</span>
                              )}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-ink">{order.customerName}</span>
                          <Badge tone={order.customerType === "registered" ? "stone" : "neutral"} uppercase={false} className="capitalize">
                            {order.customerType}
                          </Badge>
                        </div>
                        <p className={`mt-0.5 ${adminType.meta}`}>
                          <Link href={detailHref} className="hover:underline">
                            {order.orderNumber}
                          </Link>
                          <span className="mx-1.5 text-ink/35">·</span>
                          <span>{order.customerEmail}</span>
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-ink/80">{formatOrderDate(order.createdAt)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">
                        {formatMoney(order.totalPaise)}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                          {formatStatusLabel(order.paymentStatus)}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <OrderStatusControl
                          order={order}
                          canWrite={canWrite}
                          busy={updatingOrders.has(order.orderNumber)}
                          onTransition={(num, next) => void handleInlineStatusTransition(num, next)}
                        />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Link
                          href={detailHref}
                          aria-label={`View order ${order.orderNumber}`}
                          title="View order details"
                          className="inline-grid size-10 place-items-center border border-olive/35 text-ink transition-colors hover:bg-olive hover:text-white"
                        >
                          <Icon name="eye" className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="space-y-3 md:hidden">
            <div className="flex items-center justify-between border border-ink/20 bg-paper px-4 py-2.5">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  aria-label="Select all orders on this page"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  className="size-4 accent-olive"
                />
                <span>Select all on page</span>
              </label>
              <span className={adminType.meta}>{data.items.length} shown</span>
            </div>

            <ul className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
              {data.items.map((order) => {
                const detailHref = buildOrderDetailHref(order.orderNumber, filters);
                const selected = isSelected(order.orderNumber);
                const preview = order.previewItem ?? null;
                const extraLines = Math.max(0, (order.lineCount ?? 1) - 1);

                return (
                  <li
                    key={order.publicId}
                    className={`border p-4 ${selected ? "border-olive bg-olive/[0.06]" : "border-ink/20 bg-paper"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Select order ${order.orderNumber}`}
                          checked={selected}
                          onChange={() => toggleOne(order.orderNumber)}
                          className="mt-1 size-4 shrink-0 accent-olive"
                        />
                        <OrderItemThumbnail item={preview} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{order.customerName}</p>
                          <p className="truncate text-xs text-ink/75">
                            {preview ? preview.productName : "Order"}
                            {extraLines > 0 ? ` +${extraLines} more` : ""}
                          </p>
                          <p className={`mt-0.5 ${adminType.meta}`}>
                            {order.orderNumber} · {formatOrderDate(order.createdAt)}
                          </p>
                        </div>
                      </div>
                      <p className="shrink-0 font-semibold tabular-nums">{formatMoney(order.totalPaise)}</p>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                          Pay: {formatStatusLabel(order.paymentStatus)}
                        </Badge>
                        <OrderStatusControl
                          order={order}
                          canWrite={canWrite}
                          busy={updatingOrders.has(order.orderNumber)}
                          onTransition={(num, next) => void handleInlineStatusTransition(num, next)}
                        />
                      </div>
                      <Link
                        href={detailHref}
                        aria-label={`View order ${order.orderNumber}`}
                        title="View order details"
                        className="grid size-10 shrink-0 place-items-center border border-olive/35 text-ink hover:bg-olive hover:text-white"
                      >
                        <Icon name="eye" className="size-4" />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Pagination */}
          {data.totalPages > 1 && (
            <nav aria-label="Orders pagination" className="flex items-center justify-center gap-3 pt-2 print:hidden">
              <button
                type="button"
                onClick={() => applyFilterChange({ page: Math.max(1, data.page - 1) })}
                disabled={loading || data.page <= 1}
                aria-label="Previous page"
                className="grid size-11 place-items-center rounded-full border border-olive/30 text-sm font-semibold hover:bg-olive hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon name="back" className="size-4" />
              </button>
              <span className="min-w-28 text-center text-sm" aria-live="polite">
                Page {data.page} of {data.totalPages}
              </span>
              <button
                type="button"
                onClick={() => applyFilterChange({ page: Math.min(data.totalPages, data.page + 1) })}
                disabled={loading || data.page >= data.totalPages}
                aria-label="Next page"
                className="grid size-11 place-items-center rounded-full border border-olive/30 text-sm font-semibold hover:bg-olive hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon name="arrow" className="size-4" />
              </button>
            </nav>
          )}
        </>
      )}

      <ShippingSlipsPrintSheet slips={slipsToPrint} onAfterPrint={clearPrintSlips} />
    </div>
  );
}
