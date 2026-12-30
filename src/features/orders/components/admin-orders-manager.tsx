"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";
import { adminType } from "@/features/admin/typography";
import { ORDER_STATUS_VALUES, PAYMENT_STATUS_VALUES, type OrderStatus, type PaymentStatus } from "@/lib/db/schema/commerce";
import { formatMoney } from "@/lib/money";
import type { AdminOrderListResult, AdminOrderSort } from "../admin-service";
import {
  buildOrderDetailHref,
  buildOrderListApiParams,
  buildOrderListSearchParams,
  DEFAULT_ORDER_LIST_FILTERS,
  parseOrderListFiltersFromSearchParams,
  type OrderListFilters,
} from "../order-list-url";
import { formatOrderDate, formatStatusLabel, orderStatusTone, paymentStatusTone } from "./order-badges";

export default function AdminOrdersManager({
  initialData,
  initialFilters = DEFAULT_ORDER_LIST_FILTERS,
  initialValidationError = null,
}: {
  initialData: AdminOrderListResult;
  initialFilters?: OrderListFilters;
  initialValidationError?: string | null;
}) {
  const [data, setData] = useState<AdminOrderListResult>(initialData);
  const [filters, setFilters] = useState<OrderListFilters>(initialFilters);
  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialValidationError);

  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filtersRef = useRef<OrderListFilters>(initialFilters);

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

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "all" ||
    filters.paymentStatus !== "all" ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.sort !== "created_desc" ||
    filters.pageSize !== 25;

  return (
    <div className="space-y-6">
      {/* Filter & Search Bar */}
      <section aria-label="Order filters" className="border border-ink/20 bg-paper p-4 sm:p-5">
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
          {/* Desktop Table */}
          <div className={`hidden overflow-x-auto border border-ink/20 bg-paper md:block ${loading ? "opacity-60" : ""}`}>
            <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
              <thead>
                <tr className={adminType.tableHeadRow}>
                  <th className="whitespace-nowrap px-4 py-3">Order</th>
                  <th className="whitespace-nowrap px-4 py-3">Date</th>
                  <th className="whitespace-nowrap px-4 py-3">Customer</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Total</th>
                  <th className="whitespace-nowrap px-4 py-3">Payment</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((order) => {
                  const detailHref = buildOrderDetailHref(order.orderNumber, filters);
                  return (
                    <tr key={order.publicId} className="hover:bg-ink/[0.02]">
                      <td className="px-4 py-3 font-semibold">
                        <Link href={detailHref} className="underline decoration-ink/30 underline-offset-4 hover:text-olive">
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-ink/80">{formatOrderDate(order.createdAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{order.customerName}</span>
                          <Badge tone={order.customerType === "registered" ? "stone" : "neutral"} uppercase={false} className="capitalize">
                            {order.customerType}
                          </Badge>
                        </div>
                        <p className={`mt-0.5 ${adminType.meta}`}>{order.customerEmail}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">{formatMoney(order.totalPaise)}</td>
                      <td className="px-4 py-3">
                        <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                          {formatStatusLabel(order.paymentStatus)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={orderStatusTone(order.status)} uppercase={false}>
                          {formatStatusLabel(order.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <LinkButton href={detailHref} variant="outline" className="min-h-10 px-4 py-2 text-xs">
                          View order
                        </LinkButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <ul className={`space-y-3 md:hidden ${loading ? "opacity-60" : ""}`}>
            {data.items.map((order) => {
              const detailHref = buildOrderDetailHref(order.orderNumber, filters);
              return (
                <li key={order.publicId} className="border border-ink/20 bg-paper p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link href={detailHref} className="font-semibold underline underline-offset-4">
                        {order.orderNumber}
                      </Link>
                      <p className="mt-0.5 text-xs text-ink/75">{formatOrderDate(order.createdAt)}</p>
                    </div>
                    <p className="font-semibold tabular-nums">{formatMoney(order.totalPaise)}</p>
                  </div>

                  <div className="mt-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{order.customerName}</span>
                      <Badge tone={order.customerType === "registered" ? "stone" : "neutral"} uppercase={false} className="capitalize">
                        {order.customerType}
                      </Badge>
                    </div>
                    <p className={`mt-0.5 ${adminType.meta}`}>{order.customerEmail}</p>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                        Pay: {formatStatusLabel(order.paymentStatus)}
                      </Badge>
                      <Badge tone={orderStatusTone(order.status)} uppercase={false}>
                        {formatStatusLabel(order.status)}
                      </Badge>
                    </div>
                    <LinkButton href={detailHref} variant="outline" className="min-h-10 px-4 py-2 text-xs">
                      View order
                    </LinkButton>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Pagination */}
          {data.totalPages > 1 && (
            <nav aria-label="Orders pagination" className="flex items-center justify-center gap-3 pt-2">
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
    </div>
  );
}
