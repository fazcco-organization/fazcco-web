"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/fields";
import { getDistrictsForState, isDistrictInState } from "@/config/india-districts";
import { INDIA_STATES } from "@/config/india-states";
import type { CustomerAddressDto } from "./service";

const STATE_NAME_MAP = new Map<string, string>(INDIA_STATES.map(([code, name]) => [code, name]));

const clientAddressSchema = z.object({
  label: z.string().trim().max(64).optional(),
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\s-]{10,15}$/, "Please enter a valid 10-digit mobile number."),
  line1: z.string().trim().min(3, "Address line 1 is required.").max(255),
  line2: z.string().trim().max(255).optional(),
  city: z.string().trim().min(2, "City is required.").max(100),
  district: z.string().trim().min(2, "District is required.").max(100),
  stateCode: z.string().trim().min(2, "Please select a state."),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Please enter a valid 6-digit PIN code."),
  isDefault: z.boolean(),
}).superRefine((data, ctx) => {
  if (data.stateCode && !isDistrictInState(data.stateCode, data.district)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["district"],
      message: "Please select a valid district for the selected state.",
    });
  }
});

type FormState = {
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  district: string;
  stateCode: string;
  pincode: string;
  isDefault: boolean;
};

const EMPTY_FORM: FormState = {
  label: "",
  fullName: "",
  phone: "",
  line1: "",
  line2: "",
  city: "",
  district: "",
  stateCode: "",
  pincode: "",
  isDefault: false,
};

export default function AddressesManager({ initialAddresses }: { initialAddresses: CustomerAddressDto[] }) {
  const router = useRouter();
  const [addresses, setAddresses] = useState<CustomerAddressDto[]>(initialAddresses);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(initialAddresses.length === 0);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function startCreate() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, isDefault: addresses.length === 0 });
    setFieldErrors({});
    setError(null);
    setShowForm(true);
  }

  function startEdit(addr: CustomerAddressDto) {
    setEditingId(addr.publicId);
    setForm({
      label: addr.label ?? "",
      fullName: addr.fullName,
      phone: addr.phone,
      line1: addr.line1,
      line2: addr.line2 ?? "",
      city: addr.city,
      district: addr.district,
      stateCode: addr.stateCode,
      pincode: addr.pincode,
      isDefault: addr.isDefault,
    });
    setFieldErrors({});
    setError(null);
    setShowForm(true);
  }

  async function refreshFromServer() {
    const res = await fetch("/api/account/addresses", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.addresses)) {
        setAddresses(data.addresses);
      }
    }
    router.refresh();
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const parsed = clientAddressSchema.safeParse({
      ...form,
      label: form.label.trim() || undefined,
      line2: form.line2.trim() || undefined,
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_root");
        if (!errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    setSubmitting(true);
    try {
      const url = editingId ? `/api/account/addresses/${encodeURIComponent(editingId)}` : "/api/account/addresses";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || "Unable to save address.");
        setSubmitting(false);
        return;
      }
      await refreshFromServer();
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch {
      setError("Network error while saving address.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(publicId: string) {
    setBusyId(publicId);
    setError(null);
    try {
      const res = await fetch(`/api/account/addresses/${encodeURIComponent(publicId)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error?.message || "Unable to delete address.");
        return;
      }
      await refreshFromServer();
    } catch {
      setError("Network error while deleting address.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSetDefault(addr: CustomerAddressDto) {
    setBusyId(addr.publicId);
    setError(null);
    try {
      const res = await fetch(`/api/account/addresses/${encodeURIComponent(addr.publicId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: addr.label ?? undefined,
          fullName: addr.fullName,
          phone: addr.phone,
          line1: addr.line1,
          line2: addr.line2 ?? undefined,
          city: addr.city,
          district: addr.district,
          stateCode: addr.stateCode,
          pincode: addr.pincode,
          isDefault: true,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error?.message || "Unable to update default address.");
        return;
      }
      await refreshFromServer();
    } catch {
      setError("Network error while updating address.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      {error && (
        <p role="alert" className="border border-error/40 bg-white/80 px-4 py-3 text-sm text-error">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-ink/75">
          {addresses.length === 0 ? "No saved addresses yet." : `${addresses.length} saved ${addresses.length === 1 ? "address" : "addresses"}.`}
        </p>
        {!showForm && (
          <Button onClick={startCreate}>Add new address</Button>
        )}
      </div>

      {addresses.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {addresses.map((addr) => (
            <article key={addr.publicId} className="flex flex-col justify-between border border-ink/20 bg-white/50 p-5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-xl">{addr.label || addr.fullName}</h3>
                  {addr.isDefault && <Badge tone="olive">Default</Badge>}
                </div>
                <p className="mt-2 text-sm font-semibold">{addr.fullName}</p>
                <p className="mt-1 text-sm leading-6 text-ink/85">
                  {addr.line1}
                  {addr.line2 ? `, ${addr.line2}` : ""}
                  <br />
                  {addr.city}, {addr.district}
                  <br />
                  {STATE_NAME_MAP.get(addr.stateCode) ?? addr.stateCode} – {addr.pincode}
                </p>
                <p className="mt-1 text-sm text-ink/75">Phone: {addr.phone}</p>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => startEdit(addr)} disabled={busyId === addr.publicId}>
                  Edit
                </Button>
                {!addr.isDefault && (
                  <Button variant="quiet" onClick={() => handleSetDefault(addr)} disabled={busyId === addr.publicId}>
                    Set default
                  </Button>
                )}
                <Button variant="quiet" onClick={() => handleDelete(addr.publicId)} disabled={busyId === addr.publicId}>
                  {busyId === addr.publicId ? "Removing..." : "Delete"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {showForm && (
        <section className="border border-ink/20 bg-white/60 p-5 sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl">{editingId ? "Edit address" : "Add an address"}</h2>
            {addresses.length > 0 && (
              <Button variant="quiet" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            )}
          </div>
          <form onSubmit={handleSubmit} className="mt-6 grid gap-4 sm:grid-cols-2" noValidate>
            <TextField
              id="addr-label"
              label="Address label"
              placeholder="Home, Work, etc."
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              error={fieldErrors.label}
            />
            <TextField
              id="addr-fullName"
              label="Full name"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              required
              error={fieldErrors.fullName}
            />
            <TextField
              id="addr-phone"
              label="Mobile number"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              required
              error={fieldErrors.phone}
            />
            <TextField
              id="addr-pincode"
              label="PIN code"
              inputMode="numeric"
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
              required
              error={fieldErrors.pincode}
            />
            <TextField
              id="addr-line1"
              label="Address line 1"
              className="sm:col-span-2"
              value={form.line1}
              onChange={(e) => setForm({ ...form, line1: e.target.value })}
              required
              error={fieldErrors.line1}
            />
            <TextField
              id="addr-line2"
              label="Address line 2"
              className="sm:col-span-2"
              value={form.line2}
              onChange={(e) => setForm({ ...form, line2: e.target.value })}
              error={fieldErrors.line2}
            />
            <TextField
              id="addr-city"
              label="City / Town"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              required
              error={fieldErrors.city}
            />
            <SelectField
              id="addr-stateCode"
              label="State"
              className="sm:col-span-2"
              value={form.stateCode}
              onChange={(e) => setForm({ ...form, stateCode: e.target.value, district: "" })}
              required
              error={fieldErrors.stateCode}
            >
              <option value="">Select state</option>
              {INDIA_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="addr-district"
              label="District"
              className="sm:col-span-2"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              disabled={!form.stateCode}
              required
              error={fieldErrors.district}
              hint={form.stateCode ? undefined : "Select a state first."}
            >
              <option value="" disabled>
                {form.stateCode ? "Select district" : "Select state first"}
              </option>
              {form.district &&
                form.stateCode &&
                !isDistrictInState(form.stateCode, form.district) && (
                  <option value={form.district}>{form.district} (saved)</option>
                )}
              {getDistrictsForState(form.stateCode).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </SelectField>
            <div className="sm:col-span-2">
              <CheckboxField
                id="addr-isDefault"
                checked={form.isDefault}
                onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              >
                Use as my default shipping address
              </CheckboxField>
            </div>
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? "Saving..." : editingId ? "Update address" : "Save address"}
              </Button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
