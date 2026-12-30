"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/fields";
import { adminType } from "@/features/admin/typography";
import type {
  AdminCustomerListResult,
  AdminCustomerSort,
  AdminCustomerStatus,
  AdminCustomerType,
} from "@/features/customers/admin-service";
import { formatOrderDate } from "@/features/orders/components/order-badges";
import { formatMoney } from "@/lib/money";

type CustomerFilters = {
  q: string;
  type: "all" | AdminCustomerType;
  status: "all" | "active" | "inactive";
  sort: AdminCustomerSort;
  page: number;
  pageSize: number;
};

const DEFAULT_FILTERS: CustomerFilters = {
  q: "",
  type: "all",
  status: "all",
  sort: "created_desc",
  page: 1,
  pageSize: 20,
};

function typeBadge(type: AdminCustomerType) {
  return type === "registered" ? <Badge tone="olive" uppercase={false}>Registered</Badge> : <Badge tone="stone" uppercase={false}>Guest</Badge>;
}

function statusBadge(status: AdminCustomerStatus) {
  switch (status) {
    case "active":
      return <Badge tone="success" uppercase={false}>Active</Badge>;
    case "inactive":
      return <Badge tone="error" uppercase={false}>Inactive</Badge>;
    default:
      return <Badge tone="neutral" uppercase={false}>Not Applicable</Badge>;
  }
}

export default function AdminCustomersManager({ initialData }: { initialData: AdminCustomerListResult }) {
  const [data, setData] = useState<AdminCustomerListResult>(initialData);
  const [filters, setFilters] = useState<CustomerFilters>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filtersRef = useRef<CustomerFilters>(DEFAULT_FILTERS);

  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, []);

  async function fetchCustomers(nextFilters: CustomerFilters) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const sp = new URLSearchParams();
      if (nextFilters.q.trim()) sp.set("q", nextFilters.q.trim());
      if (nextFilters.type !== "all") sp.set("type", nextFilters.type);
      if (nextFilters.status !== "all") sp.set("status", nextFilters.status);
      if (nextFilters.sort !== "created_desc") sp.set("sort", nextFilters.sort);
      if (nextFilters.page > 1) sp.set("page", String(nextFilters.page));
      if (nextFilters.pageSize !== 20) sp.set("pageSize", String(nextFilters.pageSize));

      const res = await fetch(`/api/admin/customers?${sp.toString()}`, { signal: controller.signal });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to load customers.");
        return;
      }
      setData(json as AdminCustomerListResult);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError("Unable to reach the server. Please try again.");
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }

  function applyFilters(patch: Partial<CustomerFilters>, resetPage = true) {
    const next: CustomerFilters = {
      ...filtersRef.current,
      ...patch,
      page: resetPage ? 1 : (patch.page ?? filtersRef.current.page),
    };
    setFilters(next);
    void fetchCustomers(next);
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      applyFilters({ q: value }, true);
    }, 250);
  }

  function handleReset() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearchInput("");
    setFilters(DEFAULT_FILTERS);
    void fetchCustomers(DEFAULT_FILTERS);
  }

  const hasActiveFilters =
    filters.q.trim() !== "" ||
    filters.type !== "all" ||
    filters.status !== "all" ||
    filters.sort !== "created_desc";

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>Total customers</p>
          <p className={`mt-2 ${adminType.metricValue}`}>{data.summary.totalCustomers}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>Registered accounts</p>
          <p className={`mt-2 ${adminType.metricValue}`}>{data.summary.registeredCustomers}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>Guest customers</p>
          <p className={`mt-2 ${adminType.metricValue}`}>{data.summary.guestCustomers}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="border border-ink/20 bg-paper p-4 sm:p-5">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <TextField
            id="customers-search"
            label="Search customers"
            name="q"
            placeholder="Name, email, or phone…"
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
          <SelectField
            id="customers-type"
            label="Customer type"
            name="type"
            value={filters.type}
            onChange={(e) => applyFilters({ type: e.target.value as CustomerFilters["type"] })}
          >
            <option value="all">All types</option>
            <option value="registered">Registered</option>
            <option value="guest">Guest</option>
          </SelectField>
          <SelectField
            id="customers-status"
            label="Account status"
            name="status"
            value={filters.status}
            onChange={(e) => applyFilters({ status: e.target.value as CustomerFilters["status"] })}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectField>
          <SelectField
            id="customers-sort"
            label="Sort by"
            name="sort"
            value={filters.sort}
            onChange={(e) => applyFilters({ sort: e.target.value as AdminCustomerSort })}
          >
            <option value="created_desc">Newest first</option>
            <option value="created_asc">Oldest first</option>
            <option value="spent_desc">Highest lifetime spend</option>
            <option value="orders_desc">Most orders</option>
          </SelectField>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 pt-3 text-xs text-ink/70">
          <span>
            Showing {data.items.length} of {data.total} matching customer{data.total === 1 ? "" : "s"}
            {loading ? " · Refreshing…" : ""}
          </span>
          {hasActiveFilters && (
            <button type="button" onClick={handleReset} className="font-semibold text-olive underline hover:text-ink">
              Reset filters
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Could not load customers">
            <p>{error}</p>
          </StatePanel>
        </div>
      )}

      {/* Results */}
      {data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="user" typography="sans" title="No customers found">
            <p>Try adjusting your search query or filters.</p>
          </StatePanel>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto border border-ink/20 bg-paper lg:block">
            <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
              <thead>
                <tr className={`${adminType.tableHeadRow} bg-linen/60`}>
                  <th className="whitespace-nowrap px-4 py-3">Customer</th>
                  <th className="whitespace-nowrap px-4 py-3">Contact</th>
                  <th className="whitespace-nowrap px-4 py-3">Type</th>
                  <th className="whitespace-nowrap px-4 py-3">Since</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Orders</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Lifetime spend</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((c) => {
                  const detailHref = `/admin/customers/${encodeURIComponent(c.id)}`;
                  return (
                    <tr key={c.id} className="hover:bg-linen/40">
                      <td className="px-4 py-3.5">
                        <Link href={detailHref} className="font-semibold text-ink underline-offset-4 hover:text-olive hover:underline">
                          {c.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-ink">{c.email}</p>
                        <p className="text-xs text-ink/65">{c.phone || "No phone"}</p>
                      </td>
                      <td className="px-4 py-3.5">{typeBadge(c.customerType)}</td>
                      <td className="px-4 py-3.5 text-ink/80">
                        <p>{formatOrderDate(c.dateAt)}</p>
                        <p className="text-xs text-ink/60">
                          {c.customerType === "registered" ? "Registered" : "First order"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium tabular-nums">{c.totalOrders}</td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums">{formatMoney(c.lifetimeSpentPaise)}</td>
                      <td className="px-4 py-3.5">{statusBadge(c.accountStatus)}</td>
                      <td className="px-4 py-3.5 text-right">
                        <LinkButton href={detailHref} variant="outline" className="min-h-9 px-3 py-1.5 text-xs">
                          View
                        </LinkButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="grid gap-3 lg:hidden">
            {data.items.map((c) => {
              const detailHref = `/admin/customers/${encodeURIComponent(c.id)}`;
              return (
                <div key={c.id} className="space-y-3 border border-ink/20 bg-paper p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={detailHref} className="font-semibold text-ink underline">
                        {c.name}
                      </Link>
                      <p className="truncate text-xs text-ink/75">{c.email}</p>
                      <p className="text-xs text-ink/65">{c.phone || "No phone"}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {typeBadge(c.customerType)}
                      {statusBadge(c.accountStatus)}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-ink/10 pt-3 text-xs">
                    <div>
                      <p className="text-ink/60">{c.customerType === "registered" ? "Registered" : "First order"}</p>
                      <p className="font-medium">{formatOrderDate(c.dateAt)}</p>
                    </div>
                    <div>
                      <p className="text-ink/60">Orders</p>
                      <p className="font-medium">{c.totalOrders}</p>
                    </div>
                    <div>
                      <p className="text-ink/60">Lifetime spend</p>
                      <p className="font-semibold">{formatMoney(c.lifetimeSpentPaise)}</p>
                    </div>
                  </div>
                  <div className="pt-1">
                    <LinkButton href={detailHref} variant="outline" className="min-h-10 w-full text-xs">
                      View customer details
                    </LinkButton>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {data.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-ink/20 bg-paper px-4 py-3 text-sm">
              <p className="text-xs text-ink/75">
                Page {data.page} of {data.totalPages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  disabled={loading || data.page <= 1}
                  onClick={() => applyFilters({ page: data.page - 1 }, false)}
                  className="min-h-9 px-3 py-1.5 text-xs"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={loading || data.page >= data.totalPages}
                  onClick={() => applyFilters({ page: data.page + 1 }, false)}
                  className="min-h-9 px-3 py-1.5 text-xs"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
