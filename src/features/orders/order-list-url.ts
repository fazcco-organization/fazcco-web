import type { OrderStatus, PaymentStatus } from "@/lib/db/schema/commerce";
import { adminOrderListQuerySchema } from "@/lib/validation/schemas";
import type { AdminOrderSort } from "./admin-service";

export type OrderListFilters = {
  q: string;
  status: "all" | OrderStatus;
  paymentStatus: "all" | PaymentStatus;
  dateFrom: string;
  dateTo: string;
  sort: AdminOrderSort;
  page: number;
  pageSize: number;
};

export const DEFAULT_ORDER_LIST_FILTERS: OrderListFilters = {
  q: "",
  status: "all",
  paymentStatus: "all",
  dateFrom: "",
  dateTo: "",
  sort: "created_desc",
  page: 1,
  pageSize: 25,
};

function getParamValue(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  if (input instanceof URLSearchParams) {
    return input.get(key) ?? undefined;
  }
  const raw = input[key];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

export function parseOrderListFiltersFromSearchParams(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
): { filters: OrderListFilters; validationError: string | null } {
  const candidate = {
    q: getParamValue(input, "q"),
    status: getParamValue(input, "status"),
    paymentStatus: getParamValue(input, "paymentStatus"),
    dateFrom: getParamValue(input, "dateFrom"),
    dateTo: getParamValue(input, "dateTo"),
    sort: getParamValue(input, "sort"),
    page: getParamValue(input, "page"),
    pageSize: getParamValue(input, "pageSize"),
  };

  const parsed = adminOrderListQuerySchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      filters: { ...DEFAULT_ORDER_LIST_FILTERS },
      validationError: parsed.error.issues[0]?.message ?? "Invalid order filter parameters.",
    };
  }

  return {
    filters: {
      q: parsed.data.q ?? "",
      status: parsed.data.status,
      paymentStatus: parsed.data.paymentStatus,
      dateFrom: parsed.data.dateFrom ?? "",
      dateTo: parsed.data.dateTo ?? "",
      sort: parsed.data.sort,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    },
    validationError: null,
  };
}

export function buildOrderListSearchParams(filters: OrderListFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.q.trim()) sp.set("q", filters.q.trim());
  if (filters.status !== DEFAULT_ORDER_LIST_FILTERS.status) sp.set("status", filters.status);
  if (filters.paymentStatus !== DEFAULT_ORDER_LIST_FILTERS.paymentStatus) {
    sp.set("paymentStatus", filters.paymentStatus);
  }
  if (filters.dateFrom) sp.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) sp.set("dateTo", filters.dateTo);
  if (filters.sort !== DEFAULT_ORDER_LIST_FILTERS.sort) sp.set("sort", filters.sort);
  if (filters.page > 1) sp.set("page", String(filters.page));
  if (filters.pageSize !== DEFAULT_ORDER_LIST_FILTERS.pageSize) sp.set("pageSize", String(filters.pageSize));
  return sp;
}

export function buildOrderListApiParams(filters: OrderListFilters): URLSearchParams {
  const sp = buildOrderListSearchParams(filters);
  sp.set("page", String(filters.page));
  sp.set("pageSize", String(filters.pageSize));
  return sp;
}

export function buildOrderDetailHref(orderNumber: string, filters: OrderListFilters): string {
  const qs = buildOrderListSearchParams(filters).toString();
  const base = `/admin/orders/${encodeURIComponent(orderNumber)}`;
  return qs ? `${base}?returnTo=${encodeURIComponent(qs)}` : base;
}

export function sanitizeOrdersReturnQuery(rawReturnTo: string | undefined): string {
  if (!rawReturnTo) return "";
  const trimmed = rawReturnTo.trim();
  if (!trimmed || trimmed.startsWith("//") || trimmed.includes("://")) return "";
  const { filters, validationError } = parseOrderListFiltersFromSearchParams(new URLSearchParams(trimmed));
  if (validationError) return "";
  return buildOrderListSearchParams(filters).toString();
}
