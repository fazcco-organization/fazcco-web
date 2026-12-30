"use client";

import { useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/fields";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import type {
  AdminShippingListResult,
  AdminShippingRuleDto,
  AdminShippingStatusFilter,
} from "@/features/shipping/admin-service";
import { formatMoney } from "@/lib/money";

type RuleFormState = {
  chargeInr: string;
  freeOverInr: string;
  estimatedDaysMin: string;
  estimatedDaysMax: string;
  isActive: boolean;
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

function parseOptionalDays(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Enter a whole number of days." };
  }
  const num = Number.parseInt(trimmed, 10);
  if (num < 1 || num > 60) {
    return { ok: false, error: "Delivery days must be between 1 and 60." };
  }
  return { ok: true, value: num };
}

function formatUpdatedAt(iso: string | null): string {
  if (!iso) return "Not configured";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function statusBadge(rule: AdminShippingRuleDto) {
  if (!rule.configured) {
    return <Badge tone="gold" uppercase={false}>Not configured</Badge>;
  }
  if (rule.isActive) {
    return <Badge tone="success" uppercase={false}>Active</Badge>;
  }
  return <Badge tone="neutral" uppercase={false}>Inactive</Badge>;
}

export default function AdminShippingManager({ initialData }: { initialData: AdminShippingListResult }) {
  const [data, setData] = useState<AdminShippingListResult>(initialData);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdminShippingStatusFilter>("all");
  const [loading, setLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [editingRule, setEditingRule] = useState<AdminShippingRuleDto | null>(null);
  const [form, setForm] = useState<RuleFormState>({
    chargeInr: "",
    freeOverInr: "",
    estimatedDaysMin: "",
    estimatedDaysMax: "",
    isActive: true,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<AdminShippingRuleDto | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  async function fetchRules(nextQuery = query, nextStatus = statusFilter) {
    setLoading(true);
    setBannerError(null);
    try {
      const sp = new URLSearchParams();
      if (nextQuery.trim()) sp.set("q", nextQuery.trim());
      if (nextStatus !== "all") sp.set("status", nextStatus);

      const res = await fetch(`/api/admin/shipping?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to load shipping rules.");
        return;
      }
      setData(json as AdminShippingListResult);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function openEditModal(rule: AdminShippingRuleDto) {
    setEditingRule(rule);
    setForm({
      chargeInr: rule.configured ? paiseToInrInput(rule.chargePaise) : "0",
      freeOverInr: paiseToInrInput(rule.freeOverPaise),
      estimatedDaysMin: rule.estimatedDaysMin !== null ? String(rule.estimatedDaysMin) : "",
      estimatedDaysMax: rule.estimatedDaysMax !== null ? String(rule.estimatedDaysMax) : "",
      isActive: rule.configured ? rule.isActive : true,
    });
    setFormError(null);
    setFieldErrors({});
  }

  function closeEditModal() {
    if (saving) return;
    setEditingRule(null);
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingRule || saving) return;

    setFormError(null);
    const nextErrors: Record<string, string> = {};

    const chargeParsed = parseInrToPaise(form.chargeInr);
    if (!chargeParsed.ok) {
      nextErrors.chargeInr = chargeParsed.error;
    } else if (chargeParsed.value === null) {
      nextErrors.chargeInr = "Shipping charge is required.";
    }

    const freeOverParsed = parseInrToPaise(form.freeOverInr);
    if (!freeOverParsed.ok) {
      nextErrors.freeOverInr = freeOverParsed.error;
    }

    const minDaysParsed = parseOptionalDays(form.estimatedDaysMin);
    if (!minDaysParsed.ok) {
      nextErrors.estimatedDaysMin = minDaysParsed.error;
    }

    const maxDaysParsed = parseOptionalDays(form.estimatedDaysMax);
    if (!maxDaysParsed.ok) {
      nextErrors.estimatedDaysMax = maxDaysParsed.error;
    }

    if (
      minDaysParsed.ok &&
      maxDaysParsed.ok &&
      minDaysParsed.value !== null &&
      maxDaysParsed.value !== null &&
      minDaysParsed.value > maxDaysParsed.value
    ) {
      nextErrors.estimatedDaysMax = "Maximum delivery days must be at least minimum delivery days.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    if (!chargeParsed.ok || chargeParsed.value === null || !freeOverParsed.ok || !minDaysParsed.ok || !maxDaysParsed.ok) {
      return;
    }

    setFieldErrors({});
    setSaving(true);
    setBannerSuccess(null);

    try {
      const res = await fetch(`/api/admin/shipping/${encodeURIComponent(editingRule.stateCode)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chargePaise: chargeParsed.value,
          freeOverPaise: freeOverParsed.value,
          estimatedDaysMin: minDaysParsed.value,
          estimatedDaysMax: maxDaysParsed.value,
          isActive: form.isActive,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        const apiFieldErrors = json.error?.details?.fieldErrors as Record<string, string[]> | undefined;
        if (apiFieldErrors) {
          const mapped: Record<string, string> = {};
          if (apiFieldErrors.chargePaise?.[0]) mapped.chargeInr = apiFieldErrors.chargePaise[0];
          if (apiFieldErrors.freeOverPaise?.[0]) mapped.freeOverInr = apiFieldErrors.freeOverPaise[0];
          if (apiFieldErrors.estimatedDaysMin?.[0]) mapped.estimatedDaysMin = apiFieldErrors.estimatedDaysMin[0];
          if (apiFieldErrors.estimatedDaysMax?.[0]) mapped.estimatedDaysMax = apiFieldErrors.estimatedDaysMax[0];
          setFieldErrors(mapped);
        }
        setFormError(json.error?.message ?? "Failed to save shipping rule.");
        return;
      }

      const savedStateName = editingRule.stateName;
      const wasConfigured = editingRule.configured;
      setEditingRule(null);
      setBannerSuccess(
        wasConfigured
          ? `Updated shipping rule for ${savedStateName}.`
          : `Configured shipping rule for ${savedStateName}.`,
      );
      await fetchRules(query, statusFilter);
    } catch {
      setFormError("Unable to reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmToggle() {
    if (!toggleTarget || toggleBusy) return;
    setToggleBusy(true);
    setBannerError(null);
    setBannerSuccess(null);

    const nextActive = !toggleTarget.isActive;
    try {
      const res = await fetch(`/api/admin/shipping/${encodeURIComponent(toggleTarget.stateCode)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBannerError(json.error?.message ?? "Failed to update shipping rule status.");
        return;
      }

      setBannerSuccess(
        nextActive
          ? `Activated shipping for ${toggleTarget.stateName}.`
          : `Deactivated shipping for ${toggleTarget.stateName}.`,
      );
      setToggleTarget(null);
      await fetchRules(query, statusFilter);
    } catch {
      setBannerError("Unable to reach the server. Please try again.");
    } finally {
      setToggleBusy(false);
    }
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void fetchRules(query, statusFilter);
  }

  function handleResetFilters() {
    setQuery("");
    setStatusFilter("all");
    void fetchRules("", "all");
  }

  return (
    <div className="space-y-6">
      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="border border-ink/20 bg-paper p-4">
          <p className={adminType.metricLabel}>States &amp; UTs</p>
          <p className={`mt-1.5 ${adminType.metricValue}`}>{data.summary.totalStates}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-4">
          <p className={adminType.metricLabel}>Active</p>
          <p className={`mt-1.5 ${adminType.metricValue} text-olive`}>{data.summary.activeCount}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-4">
          <p className={adminType.metricLabel}>Inactive</p>
          <p className={`mt-1.5 ${adminType.metricValue}`}>{data.summary.inactiveCount}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-4">
          <p className={adminType.metricLabel}>Unconfigured</p>
          <p className={`mt-1.5 ${adminType.metricValue}`}>{data.summary.unconfiguredCount}</p>
        </div>
      </div>

      {/* Feedback banners */}
      {bannerError && (
        <div role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
          {bannerError}
        </div>
      )}
      {bannerSuccess && (
        <div role="status" className="border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
          {bannerSuccess}
        </div>
      )}

      {/* Search & Filter bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-col gap-3 border border-ink/20 bg-paper p-4 sm:flex-row sm:items-end"
      >
        <TextField
          id="shipping-search"
          label="Search state or code"
          placeholder="e.g. Kerala or KL"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1"
        />
        <SelectField
          id="shipping-status-filter"
          label="Status"
          value={statusFilter}
          onChange={(e) => {
            const next = e.target.value as AdminShippingStatusFilter;
            setStatusFilter(next);
            void fetchRules(query, next);
          }}
          className="sm:w-48"
        >
          <option value="all">All states</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="unconfigured">Not configured</option>
        </SelectField>
        <div className="flex gap-2">
          <Button type="submit" disabled={loading}>
            {loading ? "Loading..." : "Search"}
          </Button>
          {(query || statusFilter !== "all") && (
            <Button type="button" variant="outline" onClick={handleResetFilters} disabled={loading}>
              Reset
            </Button>
          )}
        </div>
      </form>

      {/* Empty / Loading / Table */}
      {loading && data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper p-8 text-center text-sm text-ink/70">
          Loading shipping rules...
        </div>
      ) : data.items.length === 0 ? (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="search" typography="sans" title="No matching states">
            <p>No Indian states or union territories matched your current search or filter.</p>
          </StatePanel>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto border border-ink/20 bg-paper md:block">
            <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
              <thead>
                <tr className={`${adminType.tableHeadRow} bg-stone/40`}>
                  <th className="whitespace-nowrap px-4 py-3">State / UT</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Shipping Charge</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Free Over</th>
                  <th className="whitespace-nowrap px-4 py-3">Est. Delivery</th>
                  <th className="whitespace-nowrap px-4 py-3">Status</th>
                  <th className="whitespace-nowrap px-4 py-3">Last Updated</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {data.items.map((rule) => (
                  <tr key={rule.stateCode} className="hover:bg-stone/20">
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink">{rule.stateName}</div>
                      <div className={adminType.meta}>{rule.stateCode}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">
                      {rule.chargePaise !== null ? formatMoney(rule.chargePaise) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right text-ink/80 tabular-nums">
                      {rule.freeOverPaise !== null ? formatMoney(rule.freeOverPaise) : "—"}
                    </td>
                    <td className="px-4 py-3 text-ink/80">
                      {rule.estimatedDaysMin !== null && rule.estimatedDaysMax !== null
                        ? `${rule.estimatedDaysMin}–${rule.estimatedDaysMax} days`
                        : rule.estimatedDaysMin !== null
                          ? `${rule.estimatedDaysMin}+ days`
                          : rule.estimatedDaysMax !== null
                            ? `Up to ${rule.estimatedDaysMax} days`
                            : "—"}
                    </td>
                    <td className="px-4 py-3">{statusBadge(rule)}</td>
                    <td className="px-4 py-3 text-xs text-ink/70">{formatUpdatedAt(rule.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-9 px-3 py-1.5 text-xs"
                          onClick={() => openEditModal(rule)}
                          disabled={loading}
                        >
                          {rule.configured ? "Edit" : "Configure"}
                        </Button>
                        {rule.configured && (
                          <Button
                            type="button"
                            variant={rule.isActive ? "outline" : "solid"}
                            className="min-h-9 px-3 py-1.5 text-xs"
                            onClick={() => setToggleTarget(rule)}
                            disabled={loading}
                          >
                            {rule.isActive ? "Deactivate" : "Activate"}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {data.items.map((rule) => (
              <div key={rule.stateCode} className="border border-ink/20 bg-paper p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-ink">{rule.stateName}</h2>
                    <p className={adminType.meta}>{rule.stateCode}</p>
                  </div>
                  {statusBadge(rule)}
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-ink/10 pt-3 text-sm">
                  <div>
                    <dt className="text-xs text-ink/65">Charge</dt>
                    <dd className="font-medium">
                      {rule.chargePaise !== null ? formatMoney(rule.chargePaise) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink/65">Free over</dt>
                    <dd>{rule.freeOverPaise !== null ? formatMoney(rule.freeOverPaise) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink/65">Est. delivery</dt>
                    <dd>
                      {rule.estimatedDaysMin !== null && rule.estimatedDaysMax !== null
                        ? `${rule.estimatedDaysMin}–${rule.estimatedDaysMax} days`
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink/65">Last updated</dt>
                    <dd className="text-xs text-ink/75">{formatUpdatedAt(rule.updatedAt)}</dd>
                  </div>
                </dl>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-9 px-3 py-1.5 text-xs"
                    onClick={() => openEditModal(rule)}
                    disabled={loading}
                  >
                    {rule.configured ? "Edit" : "Configure"}
                  </Button>
                  {rule.configured && (
                    <Button
                      type="button"
                      variant={rule.isActive ? "outline" : "solid"}
                      className="min-h-9 px-3 py-1.5 text-xs"
                      onClick={() => setToggleTarget(rule)}
                      disabled={loading}
                    >
                      {rule.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={editingRule !== null}
        onClose={closeEditModal}
        title={
          editingRule
            ? `${editingRule.configured ? "Edit" : "Configure"} Shipping — ${editingRule.stateName} (${editingRule.stateCode})`
            : "Configure Shipping"
        }
        typography="sans"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="border border-error/40 bg-error/10 px-3 py-2 text-sm text-error">
              {formError}
            </div>
          )}

          <TextField
            id="rule-charge-inr"
            label="Shipping charge (INR)"
            type="text"
            inputMode="decimal"
            required
            placeholder="e.g. 60"
            hint="Enter 0 for free shipping. Stored in integer paise on the server."
            error={fieldErrors.chargeInr}
            value={form.chargeInr}
            onChange={(e) => setForm((f) => ({ ...f, chargeInr: e.target.value }))}
          />

          <TextField
            id="rule-free-over-inr"
            label="Free shipping threshold (INR)"
            type="text"
            inputMode="decimal"
            placeholder="e.g. 999"
            hint="Leave blank if free shipping threshold does not apply."
            error={fieldErrors.freeOverInr}
            value={form.freeOverInr}
            onChange={(e) => setForm((f) => ({ ...f, freeOverInr: e.target.value }))}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              id="rule-days-min"
              label="Min delivery days"
              type="text"
              inputMode="numeric"
              placeholder="e.g. 2"
              error={fieldErrors.estimatedDaysMin}
              value={form.estimatedDaysMin}
              onChange={(e) => setForm((f) => ({ ...f, estimatedDaysMin: e.target.value }))}
            />
            <TextField
              id="rule-days-max"
              label="Max delivery days"
              type="text"
              inputMode="numeric"
              placeholder="e.g. 4"
              error={fieldErrors.estimatedDaysMax}
              value={form.estimatedDaysMax}
              onChange={(e) => setForm((f) => ({ ...f, estimatedDaysMax: e.target.value }))}
            />
          </div>

          <CheckboxField
            id="rule-is-active"
            checked={form.isActive}
            onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
          >
            Active for checkout (customers in this state can place orders)
          </CheckboxField>

          <div className="flex flex-col-reverse gap-3 border-t border-ink/15 pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={closeEditModal} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Rule"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation Dialog */}
      <ConfirmDialog
        open={toggleTarget !== null}
        onClose={() => !toggleBusy && setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggle()}
        busy={toggleBusy}
        title={
          toggleTarget?.isActive
            ? `Deactivate shipping for ${toggleTarget.stateName}?`
            : `Activate shipping for ${toggleTarget?.stateName ?? ""}?`
        }
        description={
          toggleTarget?.isActive
            ? `Customers selecting ${toggleTarget.stateName} at checkout will not be able to complete an order while this rule is inactive.`
            : `Customers selecting ${toggleTarget?.stateName ?? ""} at checkout will be able to place orders using the configured shipping charge.`
        }
        confirmLabel={toggleTarget?.isActive ? "Deactivate" : "Activate"}
        typography="sans"
      />
    </div>
  );
}
