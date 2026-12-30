"use client";

import { useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/fields";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import type {
  AdminCouponComputedStatus,
  AdminCouponDetailDto,
  AdminCouponDto,
  AdminCouponListResult,
  AdminCouponStatusFilter,
} from "@/features/coupons/admin-service";
import { formatMoney } from "@/lib/money";

type CouponFormState = {
  code: string;
  description: string;
  discountType: "percentage" | "fixed";
  discountValue: string;
  maxDiscountInr: string;
  minOrderInr: string;
  usageLimit: string;
  perUserLimit: string;
  startsAtLocal: string;
  expiresAtLocal: string;
  isActive: boolean;
};

const EMPTY_FORM: CouponFormState = {
  code: "",
  description: "",
  discountType: "percentage",
  discountValue: "",
  maxDiscountInr: "",
  minOrderInr: "0",
  usageLimit: "",
  perUserLimit: "",
  startsAtLocal: "",
  expiresAtLocal: "",
  isActive: true,
};

function paiseToInrInput(paise: number | null): string {
  if (paise === null) return "";
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

function parseInrToPaise(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, error: "Enter a valid non-negative INR amount (up to 2 decimal places)." };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: "Amount cannot be negative." };
  }
  return { ok: true, value: Math.round(num * 100) };
}

function parseOptionalPositiveInt(raw: string, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} must be a whole number.` };
  }
  const num = Number.parseInt(trimmed, 10);
  if (num < 1 || num > 1_000_000) {
    return { ok: false, error: `${label} must be between 1 and 1,000,000.` };
  }
  return { ok: true, value: num };
}

function isoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(local: string): string | null {
  const trimmed = local.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function statusBadge(status: AdminCouponComputedStatus) {
  switch (status) {
    case "active":
      return <Badge tone="success" uppercase={false}>Active</Badge>;
    case "scheduled":
      return <Badge tone="gold" uppercase={false}>Scheduled</Badge>;
    case "expired":
      return <Badge tone="error" uppercase={false}>Expired</Badge>;
    default:
      return <Badge tone="neutral" uppercase={false}>Inactive</Badge>;
  }
}

export default function AdminCouponsManager({ initialData }: { initialData: AdminCouponListResult }) {
  const [data, setData] = useState<AdminCouponListResult>(initialData);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdminCouponStatusFilter>("all");
  const [page, setPage] = useState(initialData.page);
  const [loading, setLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<AdminCouponDto | null>(null);
  const [form, setForm] = useState<CouponFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<AdminCouponDto | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCouponDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [usageModalCoupon, setUsageModalCoupon] = useState<AdminCouponDetailDto | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  async function fetchCoupons(nextQuery = query, nextStatus = statusFilter, nextPage = page) {
    setLoading(true);
    setBannerError(null);
    try {
      const sp = new URLSearchParams();
      if (nextQuery.trim()) sp.set("q", nextQuery.trim());
      if (nextStatus !== "all") sp.set("status", nextStatus);
      sp.set("page", String(nextPage));
      sp.set("pageSize", String(data.pageSize));

      const res = await fetch(`/api/admin/coupons?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to load coupons.");
        return;
      }
      setData(json as AdminCouponListResult);
      setPage((json as AdminCouponListResult).page);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function openCreateModal() {
    setEditingCoupon(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  function openEditModal(coupon: AdminCouponDto) {
    setEditingCoupon(coupon);
    setForm({
      code: coupon.code,
      description: coupon.description ?? "",
      discountType: coupon.discountType,
      discountValue:
        coupon.discountType === "percentage"
          ? String(coupon.discountValue)
          : paiseToInrInput(coupon.discountValue),
      maxDiscountInr: paiseToInrInput(coupon.maxDiscountPaise),
      minOrderInr: paiseToInrInput(coupon.minOrderPaise),
      usageLimit: coupon.usageLimit !== null ? String(coupon.usageLimit) : "",
      perUserLimit: coupon.perUserLimit !== null ? String(coupon.perUserLimit) : "",
      startsAtLocal: isoToLocalInput(coupon.startsAt),
      expiresAtLocal: isoToLocalInput(coupon.expiresAt),
      isActive: coupon.isActive,
    });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setEditingCoupon(null);
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;

    setFormError(null);
    const nextErrors: Record<string, string> = {};

    const normalizedCode = form.code.trim().toUpperCase();
    if (normalizedCode.length < 2 || normalizedCode.length > 64 || !/^[A-Z0-9_-]+$/.test(normalizedCode)) {
      nextErrors.code = "Code must be 2–64 characters using letters, numbers, hyphens, or underscores.";
    }

    let discountValue = 0;
    if (form.discountType === "percentage") {
      if (!/^\d+$/.test(form.discountValue.trim())) {
        nextErrors.discountValue = "Enter a whole percentage between 1 and 100.";
      } else {
        discountValue = Number.parseInt(form.discountValue.trim(), 10);
        if (discountValue < 1 || discountValue > 100) {
          nextErrors.discountValue = "Percentage discount must be between 1 and 100.";
        }
      }
    } else {
      const fixedParsed = parseInrToPaise(form.discountValue);
      if (!fixedParsed.ok) {
        nextErrors.discountValue = fixedParsed.error;
      } else if (fixedParsed.value === null || fixedParsed.value < 1) {
        nextErrors.discountValue = "Fixed discount must be at least ₹0.01.";
      } else {
        discountValue = fixedParsed.value;
      }
    }

    const maxDiscountParsed =
      form.discountType === "percentage" ? parseInrToPaise(form.maxDiscountInr) : ({ ok: true, value: null } as const);
    if (!maxDiscountParsed.ok) {
      nextErrors.maxDiscountInr = maxDiscountParsed.error;
    }

    const minOrderParsed = parseInrToPaise(form.minOrderInr || "0");
    if (!minOrderParsed.ok) {
      nextErrors.minOrderInr = minOrderParsed.error;
    } else if (minOrderParsed.value === null) {
      nextErrors.minOrderInr = "Minimum order amount is required (use 0 for no minimum).";
    }

    const usageLimitParsed = parseOptionalPositiveInt(form.usageLimit, "Usage limit");
    if (!usageLimitParsed.ok) nextErrors.usageLimit = usageLimitParsed.error;

    const perUserLimitParsed = parseOptionalPositiveInt(form.perUserLimit, "Per-customer limit");
    if (!perUserLimitParsed.ok) nextErrors.perUserLimit = perUserLimitParsed.error;

    const startsAtIso = localInputToIso(form.startsAtLocal);
    const expiresAtIso = localInputToIso(form.expiresAtLocal);
    if (form.startsAtLocal.trim() && !startsAtIso) nextErrors.startsAtLocal = "Invalid start date/time.";
    if (form.expiresAtLocal.trim() && !expiresAtIso) nextErrors.expiresAtLocal = "Invalid expiry date/time.";
    if (startsAtIso && expiresAtIso && new Date(startsAtIso).getTime() >= new Date(expiresAtIso).getTime()) {
      nextErrors.expiresAtLocal = "Expiry date must be later than start date.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    if (!maxDiscountParsed.ok || !minOrderParsed.ok || minOrderParsed.value === null || !usageLimitParsed.ok || !perUserLimitParsed.ok) {
      return;
    }

    setFieldErrors({});
    setSaving(true);
    setBannerSuccess(null);

    const payload = {
      code: normalizedCode,
      description: form.description.trim() || null,
      discountType: form.discountType,
      discountValue,
      maxDiscountPaise: maxDiscountParsed.value,
      minOrderPaise: minOrderParsed.value,
      usageLimit: usageLimitParsed.value,
      perUserLimit: perUserLimitParsed.value,
      startsAt: startsAtIso,
      expiresAt: expiresAtIso,
      isActive: form.isActive,
    };

    try {
      const url = editingCoupon
        ? `/api/admin/coupons/${encodeURIComponent(editingCoupon.publicId)}`
        : "/api/admin/coupons";
      const res = await fetch(url, {
        method: editingCoupon ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        const apiFieldErrors = json.error?.details?.fieldErrors as Record<string, string[]> | undefined;
        if (apiFieldErrors) {
          const mapped: Record<string, string> = {};
          if (apiFieldErrors.code?.[0]) mapped.code = apiFieldErrors.code[0];
          if (apiFieldErrors.discountValue?.[0]) mapped.discountValue = apiFieldErrors.discountValue[0];
          if (apiFieldErrors.maxDiscountPaise?.[0]) mapped.maxDiscountInr = apiFieldErrors.maxDiscountPaise[0];
          if (apiFieldErrors.minOrderPaise?.[0]) mapped.minOrderInr = apiFieldErrors.minOrderPaise[0];
          if (apiFieldErrors.usageLimit?.[0]) mapped.usageLimit = apiFieldErrors.usageLimit[0];
          if (apiFieldErrors.perUserLimit?.[0]) mapped.perUserLimit = apiFieldErrors.perUserLimit[0];
          if (apiFieldErrors.startsAt?.[0]) mapped.startsAtLocal = apiFieldErrors.startsAt[0];
          if (apiFieldErrors.expiresAt?.[0]) mapped.expiresAtLocal = apiFieldErrors.expiresAt[0];
          setFieldErrors(mapped);
        }
        setFormError(json.error?.message ?? "Failed to save coupon.");
        return;
      }

      setModalOpen(false);
      setEditingCoupon(null);
      setBannerSuccess(
        editingCoupon ? `Updated coupon ${normalizedCode}.` : `Created coupon ${normalizedCode}.`,
      );
      await fetchCoupons(query, statusFilter, editingCoupon ? page : 1);
    } catch {
      setFormError("Unable to reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmToggleActive() {
    if (!toggleTarget || toggleBusy) return;
    setToggleBusy(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch(`/api/admin/coupons/${encodeURIComponent(toggleTarget.publicId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: !toggleTarget.isActive }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to update coupon status.");
        return;
      }
      setBannerSuccess(
        `${toggleTarget.code} is now ${!toggleTarget.isActive ? "active" : "inactive"}.`,
      );
      setToggleTarget(null);
      await fetchCoupons(query, statusFilter, page);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setToggleBusy(false);
    }
  }

  async function confirmDeleteCoupon() {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch(`/api/admin/coupons/${encodeURIComponent(deleteTarget.publicId)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to delete coupon.");
        setDeleteTarget(null);
        return;
      }
      setBannerSuccess(`Deleted unused coupon ${deleteTarget.code}.`);
      setDeleteTarget(null);
      await fetchCoupons(query, statusFilter, page);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function openUsageModal(coupon: AdminCouponDto) {
    setUsageLoading(true);
    setBannerError(null);
    try {
      const res = await fetch(`/api/admin/coupons/${encodeURIComponent(coupon.publicId)}`);
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to load coupon usage details.");
        return;
      }
      setUsageModalCoupon(json.coupon as AdminCouponDetailDto);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setUsageLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Overview summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="border border-ink/15 bg-paper p-4">
          <p className={adminType.metricLabel}>Total coupons</p>
          <p className={`mt-1.5 ${adminType.metricValue}`}>{data.summary.totalCount}</p>
        </div>
        <div className="border border-ink/15 bg-paper p-4">
          <p className={adminType.metricLabel}>Active</p>
          <p className={`mt-1.5 ${adminType.metricValue} text-olive`}>{data.summary.activeCount}</p>
        </div>
        <div className="border border-ink/15 bg-paper p-4">
          <p className={adminType.metricLabel}>Expired</p>
          <p className={`mt-1.5 ${adminType.metricValue} text-error`}>{data.summary.expiredCount}</p>
        </div>
        <div className="border border-ink/15 bg-paper p-4">
          <p className={adminType.metricLabel}>Total redemptions</p>
          <p className={`mt-1.5 ${adminType.metricValue}`}>{data.summary.totalRedemptions}</p>
        </div>
      </div>

      {/* Toolbar: Search + Status filter + Create button */}
      <div className="border border-ink/15 bg-paper p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <form
            className="grid flex-1 gap-3 sm:max-w-2xl sm:grid-cols-[1fr_11rem_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              void fetchCoupons(query, statusFilter, 1);
            }}
          >
            <TextField
              id="coupon-search"
              label="Search code or description"
              placeholder="e.g. WELCOME10"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <SelectField
              id="coupon-status-filter"
              label="Status"
              value={statusFilter}
              onChange={(e) => {
                const next = e.target.value as AdminCouponStatusFilter;
                setStatusFilter(next);
                void fetchCoupons(query, next, 1);
              }}
            >
              <option value="all">All ({data.summary.totalCount})</option>
              <option value="active">Active ({data.summary.activeCount})</option>
              <option value="scheduled">Scheduled ({data.summary.scheduledCount})</option>
              <option value="inactive">Inactive ({data.summary.inactiveCount})</option>
              <option value="expired">Expired ({data.summary.expiredCount})</option>
            </SelectField>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" disabled={loading}>
                {loading ? "Loading…" : "Filter"}
              </Button>
            </div>
          </form>

          <Button type="button" onClick={openCreateModal}>
            Create coupon
          </Button>
        </div>
      </div>

      {/* Status banners */}
      {bannerError && (
        <div role="alert" className="border border-red-800/30 bg-red-50 px-4 py-3 text-sm text-red-900">
          {bannerError}
        </div>
      )}
      {bannerSuccess && (
        <div role="status" className="border border-olive/30 bg-olive/10 px-4 py-3 text-sm text-ink">
          {bannerSuccess}
        </div>
      )}

      {/* Coupons table */}
      <div className="border border-ink/15 bg-paper">
        {data.items.length === 0 ? (
          <StatePanel icon="bag" typography="sans" title="No coupons found">
            <p>
              {query || statusFilter !== "all"
                ? "Try adjusting your search or status filter."
                : "Create a discount code to offer percentage or fixed-amount promotions at checkout."}
            </p>
            <div className="mt-4">
              {query || statusFilter !== "all" ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                    void fetchCoupons("", "all", 1);
                  }}
                >
                  Clear filters
                </Button>
              ) : (
                <Button type="button" onClick={openCreateModal}>
                  Create first coupon
                </Button>
              )}
            </div>
          </StatePanel>
        ) : (
          <div className="overflow-x-auto">
            <table className={`w-full min-w-[820px] border-collapse text-left ${adminType.tableBody}`}>
              <thead>
                <tr className={`${adminType.tableHeadRow} bg-ink/[0.03]`}>
                  <th className="whitespace-nowrap px-4 py-3">Code</th>
                  <th className="whitespace-nowrap px-4 py-3">Discount</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Min order</th>
                  <th className="whitespace-nowrap px-4 py-3">Usage / Limits</th>
                  <th className="whitespace-nowrap px-4 py-3">Validity</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((coupon) => (
                  <tr key={coupon.publicId} className="hover:bg-ink/[0.02]">
                    <td className="px-4 py-3 align-top">
                      <p className="font-mono font-semibold text-ink">{coupon.code}</p>
                      {coupon.description && (
                        <p className="mt-0.5 max-w-xs text-xs text-ink/70">{coupon.description}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-medium text-ink">
                        {coupon.discountType === "percentage"
                          ? `${coupon.discountValue}% off`
                          : `${formatMoney(coupon.discountValue)} off`}
                      </p>
                      {coupon.discountType === "percentage" && coupon.maxDiscountPaise !== null && (
                        <p className="mt-0.5 text-xs text-ink/70">
                          Max {formatMoney(coupon.maxDiscountPaise)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {coupon.minOrderPaise > 0 ? formatMoney(coupon.minOrderPaise) : "None"}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="text-ink">
                        {coupon.usedCount}
                        {coupon.usageLimit !== null ? ` / ${coupon.usageLimit}` : " / ∞"}
                      </p>
                      <p className="mt-0.5 text-xs text-ink/70">
                        Per customer: {coupon.perUserLimit !== null ? coupon.perUserLimit : "Unlimited"}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink/80">
                      <p>Start: {formatDateTime(coupon.startsAt)}</p>
                      <p className="mt-0.5">End: {formatDateTime(coupon.expiresAt)}</p>
                    </td>
                    <td className="px-4 py-3 align-top">{statusBadge(coupon.computedStatus)}</td>
                    <td className="px-4 py-3 align-top text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-9 px-3 py-1.5 text-xs"
                          onClick={() => openEditModal(coupon)}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-9 px-3 py-1.5 text-xs"
                          onClick={() => setToggleTarget(coupon)}
                        >
                          {coupon.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          type="button"
                          variant="quiet"
                          className="min-h-9 px-3 py-1.5 text-xs"
                          disabled={usageLoading}
                          onClick={() => void openUsageModal(coupon)}
                        >
                          Usage
                        </Button>
                        <Button
                          type="button"
                          variant="quiet"
                          className="min-h-9 px-3 py-1.5 text-xs"
                          disabled={coupon.usedCount > 0}
                          title={
                            coupon.usedCount > 0
                              ? "Used coupons cannot be deleted; deactivate instead."
                              : "Delete unused coupon"
                          }
                          onClick={() => setDeleteTarget(coupon)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {data.totalPages > 1 && (
        <div className="flex items-center justify-between border border-ink/15 bg-paper px-4 py-3 text-sm">
          <p className="text-ink/70">
            Page {data.page} of {data.totalPages} ({data.total} coupons)
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-9 px-3 py-1.5 text-xs"
              disabled={loading || data.page <= 1}
              onClick={() => void fetchCoupons(query, statusFilter, data.page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-9 px-3 py-1.5 text-xs"
              disabled={loading || data.page >= data.totalPages}
              onClick={() => void fetchCoupons(query, statusFilter, data.page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editingCoupon ? `Edit coupon ${editingCoupon.code}` : "Create coupon"}
        typography="sans"
      >
        <p className="mb-4 text-xs text-ink/70">
          Configure discount rules, minimum order, and redemption limits. Monetary amounts are entered in INR.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleSave(e)}>
          {formError && (
            <div role="alert" className="border border-red-800/30 bg-red-50 px-3 py-2 text-sm text-red-900">
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="coupon-form-code"
              label="Coupon code"
              placeholder="WELCOME10"
              value={form.code}
              error={fieldErrors.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              required
            />
            <SelectField
              id="coupon-form-type"
              label="Discount type"
              value={form.discountType}
              onChange={(e) =>
                setForm((f) => ({ ...f, discountType: e.target.value as "percentage" | "fixed" }))
              }
            >
              <option value="percentage">Percentage (%)</option>
              <option value="fixed">Fixed amount (₹)</option>
            </SelectField>
          </div>

          <TextField
            id="coupon-form-description"
            label="Description (optional)"
            placeholder="10% off first order above ₹499"
            value={form.description}
            error={fieldErrors.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="coupon-form-value"
              label={form.discountType === "percentage" ? "Discount percentage (1–100)" : "Discount amount (₹)"}
              placeholder={form.discountType === "percentage" ? "10" : "250"}
              value={form.discountValue}
              error={fieldErrors.discountValue}
              onChange={(e) => setForm((f) => ({ ...f, discountValue: e.target.value }))}
              required
            />
            {form.discountType === "percentage" ? (
              <TextField
                id="coupon-form-max"
                label="Max discount cap (₹, optional)"
                placeholder="500"
                value={form.maxDiscountInr}
                error={fieldErrors.maxDiscountInr}
                onChange={(e) => setForm((f) => ({ ...f, maxDiscountInr: e.target.value }))}
              />
            ) : (
              <div className="flex items-end pb-2 text-xs text-ink/60">
                Fixed discounts are automatically capped at the order subtotal.
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              id="coupon-form-min-order"
              label="Min order (₹)"
              placeholder="0"
              value={form.minOrderInr}
              error={fieldErrors.minOrderInr}
              onChange={(e) => setForm((f) => ({ ...f, minOrderInr: e.target.value }))}
            />
            <TextField
              id="coupon-form-usage-limit"
              label="Total usage limit"
              placeholder="Unlimited"
              value={form.usageLimit}
              error={fieldErrors.usageLimit}
              onChange={(e) => setForm((f) => ({ ...f, usageLimit: e.target.value }))}
            />
            <TextField
              id="coupon-form-per-user"
              label="Per-customer limit"
              placeholder="Unlimited"
              value={form.perUserLimit}
              error={fieldErrors.perUserLimit}
              onChange={(e) => setForm((f) => ({ ...f, perUserLimit: e.target.value }))}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="coupon-form-starts-at"
              label="Starts at (optional)"
              type="datetime-local"
              value={form.startsAtLocal}
              error={fieldErrors.startsAtLocal}
              onChange={(e) => setForm((f) => ({ ...f, startsAtLocal: e.target.value }))}
            />
            <TextField
              id="coupon-form-expires-at"
              label="Expires at (optional)"
              type="datetime-local"
              value={form.expiresAtLocal}
              error={fieldErrors.expiresAtLocal}
              onChange={(e) => setForm((f) => ({ ...f, expiresAtLocal: e.target.value }))}
            />
          </div>

          <CheckboxField
            id="coupon-form-active"
            checked={form.isActive}
            onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
          >
            Coupon is active
          </CheckboxField>

          <div className="flex justify-end gap-3 border-t border-ink/15 pt-4">
            <Button type="button" variant="outline" disabled={saving} onClick={closeModal}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : editingCoupon ? "Save changes" : "Create coupon"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Usage Details Modal */}
      <Modal
        open={Boolean(usageModalCoupon)}
        onClose={() => setUsageModalCoupon(null)}
        title={usageModalCoupon ? `Usage for ${usageModalCoupon.code}` : "Coupon usage"}
        typography="sans"
      >
        {usageModalCoupon && (
          <div className="space-y-4">
            <p className="text-xs text-ink/70">
              {usageModalCoupon.usedCount} total redemption(s)
              {usageModalCoupon.usageLimit !== null ? ` of ${usageModalCoupon.usageLimit}` : ""}.
            </p>
            {usageModalCoupon.recentUsages.length === 0 ? (
              <p className="text-sm text-ink/70">No orders have redeemed this coupon yet.</p>
            ) : (
              <div className="max-h-80 overflow-y-auto border border-ink/15">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className={`${adminType.tableHeadRow} bg-ink/[0.03]`}>
                      <th className="whitespace-nowrap px-3 py-2">Order</th>
                      <th className="whitespace-nowrap px-3 py-2">Customer</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right">Discount</th>
                      <th className="whitespace-nowrap px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/10">
                    {usageModalCoupon.recentUsages.map((u) => (
                      <tr key={u.orderNumber}>
                        <td className="px-3 py-2 font-mono font-medium">{u.orderNumber}</td>
                        <td className="px-3 py-2">
                          <p>{u.guestEmail}</p>
                          <p className="text-ink/60">{u.customerType}</p>
                        </td>
                        <td className="px-3 py-2 font-medium">{formatMoney(u.discountPaise)}</td>
                        <td className="px-3 py-2">
                          {u.orderStatus} / {u.paymentStatus}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={() => setUsageModalCoupon(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Activate/Deactivate Confirmation */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => !toggleBusy && setToggleTarget(null)}
        onConfirm={() => void confirmToggleActive()}
        title={toggleTarget?.isActive ? `Deactivate ${toggleTarget.code}?` : `Activate ${toggleTarget?.code}?`}
        description={
          toggleTarget?.isActive
            ? "Customers will no longer be able to apply this coupon at checkout."
            : "Customers will be able to apply this coupon if within its validity dates and limits."
        }
        confirmLabel={toggleTarget?.isActive ? "Deactivate" : "Activate"}
        busy={toggleBusy}
        typography="sans"
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleteBusy && setDeleteTarget(null)}
        onConfirm={() => void confirmDeleteCoupon()}
        title={deleteTarget ? `Delete ${deleteTarget.code}?` : "Delete coupon?"}
        description="This permanently removes the unused coupon. If a coupon has been redeemed, deactivate it instead."
        confirmLabel="Delete coupon"
        busy={deleteBusy}
        typography="sans"
      />
    </div>
  );
}
