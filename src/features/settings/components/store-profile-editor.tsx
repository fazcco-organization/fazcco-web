"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/fields";
import { adminType } from "@/features/admin/typography";
import type { AdminStoreProfileResult } from "@/features/settings/service";
import {
  formatPhoneHref,
  formatWhatsappHref,
  storeProfileInputSchema,
  type StoreProfile,
} from "@/features/settings/store-profile";

type FormValues = {
  businessName: string;
  tagline: string;
  websiteUrl: string;
  supportEmail: string;
  supportPhone: string;
  businessAddress: string;
  googleMapsUrl: string;
  whatsapp: string;
  supportHours: string;
  instagram: string;
  facebook: string;
  youtube: string;
  gstin: string;
};

type FieldErrors = Partial<Record<keyof FormValues, string>>;

function toFormValues(profile: StoreProfile): FormValues {
  return {
    businessName: profile.businessName,
    tagline: profile.tagline,
    websiteUrl: profile.websiteUrl,
    supportEmail: profile.supportEmail,
    supportPhone: profile.supportPhone,
    businessAddress: profile.businessAddress,
    googleMapsUrl: profile.googleMapsUrl,
    whatsapp: profile.whatsapp ?? "",
    supportHours: profile.supportHours ?? "",
    instagram: profile.socialLinks.instagram ?? "",
    facebook: profile.socialLinks.facebook ?? "",
    youtube: profile.socialLinks.youtube ?? "",
    gstin: profile.gstin ?? "",
  };
}

function buildPayload(values: FormValues) {
  return {
    businessName: values.businessName,
    tagline: values.tagline,
    websiteUrl: values.websiteUrl,
    supportEmail: values.supportEmail,
    supportPhone: values.supportPhone,
    businessAddress: values.businessAddress,
    googleMapsUrl: values.googleMapsUrl,
    whatsapp: values.whatsapp || null,
    supportHours: values.supportHours || null,
    socialLinks: {
      instagram: values.instagram || null,
      facebook: values.facebook || null,
      youtube: values.youtube || null,
    },
    gstin: values.gstin || null,
  };
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return "Using confirmed defaults (not yet saved to database)";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Saved";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function StoreProfileEditor({ initialData }: { initialData: AdminStoreProfileResult }) {
  const [savedSnapshot, setSavedSnapshot] = useState<AdminStoreProfileResult>(initialData);
  const [values, setValues] = useState<FormValues>(() => toFormValues(initialData.profile));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const baseline = useMemo(() => toFormValues(savedSnapshot.profile), [savedSnapshot.profile]);
  const isDirty = useMemo(
    () => (Object.keys(baseline) as (keyof FormValues)[]).some((k) => values[k] !== baseline[k]),
    [values, baseline],
  );

  useEffect(() => {
    if (!isDirty) return;
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  function updateField<K extends keyof FormValues>(key: K, next: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: next }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    if (successMessage) setSuccessMessage(null);
    if (serverError) setServerError(null);
  }

  function handleReset() {
    setValues(baseline);
    setErrors({});
    setServerError(null);
    setSuccessMessage(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current) return;

    const parsed = storeProfileInputSchema.safeParse(buildPayload(values));
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path;
        let key: keyof FormValues | undefined;
        if (path[0] === "socialLinks" && typeof path[1] === "string") {
          key = path[1] as keyof FormValues;
        } else if (typeof path[0] === "string") {
          key = path[0] as keyof FormValues;
        }
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setErrors(nextErrors);
      setServerError("Please fix the highlighted fields before saving.");
      setSuccessMessage(null);
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    setServerError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setServerError(data?.error?.message ?? "Could not save store profile. Please try again.");
        return;
      }

      const updated = data as AdminStoreProfileResult;
      setSavedSnapshot(updated);
      setValues(toFormValues(updated.profile));
      setErrors({});
      setSuccessMessage("Store profile saved and storefront cache updated.");
    } catch {
      setServerError("Network error while saving settings. Please try again.");
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  const previewWhatsappHref = values.whatsapp.trim() ? formatWhatsappHref(values.whatsapp) : null;

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1.45fr_0.95fr]">
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border border-ink/20 bg-paper p-4 sm:px-6">
          <div className="space-y-0.5 text-sm">
            <p className="font-semibold text-ink">
              {savedSnapshot.isPersisted ? "Saved in database" : "Default profile active"}
            </p>
            <p className="text-xs text-ink/70">
              Last updated: {formatSavedTime(savedSnapshot.updatedAt)}
              {savedSnapshot.updatedByAdminName ? ` by ${savedSnapshot.updatedByAdminName}` : ""}
            </p>
          </div>
          {isDirty ? (
            <Badge tone="gold" uppercase={false}>Unsaved changes</Badge>
          ) : (
            <Badge tone="success" uppercase={false}>Up to date</Badge>
          )}
        </div>

        {serverError && (
          <div role="alert" className="border border-error/40 bg-error/5 px-4 py-3 text-sm text-error">
            {serverError}
          </div>
        )}
        {successMessage && (
          <div role="status" className="border border-success/40 bg-success/5 px-4 py-3 text-sm text-success">
            {successMessage}
          </div>
        )}

        <section className="space-y-5 border border-ink/20 bg-paper p-5 sm:p-6">
          <div>
            <p className={adminType.eyebrow}>Brand Identity</p>
            <h2 className={`mt-1 ${adminType.sectionHeading}`}>Store &amp; Website Details</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="businessName"
              label="Business name"
              required
              value={values.businessName}
              onChange={(e) => updateField("businessName", e.target.value)}
              error={errors.businessName}
            />
            <TextField
              id="websiteUrl"
              label="Website URL"
              type="url"
              required
              placeholder="https://www.fazcco.com"
              value={values.websiteUrl}
              onChange={(e) => updateField("websiteUrl", e.target.value)}
              error={errors.websiteUrl}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="tagline"
              label="Brand tagline"
              required
              value={values.tagline}
              onChange={(e) => updateField("tagline", e.target.value)}
              error={errors.tagline}
            />
            <TextField
              id="gstin"
              label="GSTIN"
              placeholder="Leave blank if not applicable"
              value={values.gstin}
              onChange={(e) => updateField("gstin", e.target.value.toUpperCase())}
              error={errors.gstin}
            />
          </div>
        </section>

        <section className="space-y-5 border border-ink/20 bg-paper p-5 sm:p-6">
          <div>
            <p className={adminType.eyebrow}>Customer Care &amp; Location</p>
            <h2 className={`mt-1 ${adminType.sectionHeading}`}>Contact &amp; Address</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="supportEmail"
              label="Support email"
              type="email"
              required
              placeholder="info@fazcco.com"
              value={values.supportEmail}
              onChange={(e) => updateField("supportEmail", e.target.value)}
              error={errors.supportEmail}
            />
            <TextField
              id="supportPhone"
              label="Customer care phone"
              type="tel"
              required
              placeholder="+91 9645117229"
              value={values.supportPhone}
              onChange={(e) => updateField("supportPhone", e.target.value)}
              error={errors.supportPhone}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="whatsapp"
              label="WhatsApp number"
              type="tel"
              placeholder="+91 9645117229"
              hint="Shown as a direct WhatsApp chat link when provided."
              value={values.whatsapp}
              onChange={(e) => updateField("whatsapp", e.target.value)}
              error={errors.whatsapp}
            />
            <TextField
              id="supportHours"
              label="Support hours"
              placeholder="Mon–Sat, 9:30 AM – 6:00 PM IST"
              value={values.supportHours}
              onChange={(e) => updateField("supportHours", e.target.value)}
              error={errors.supportHours}
            />
          </div>

          <TextAreaField
            id="businessAddress"
            label="Full business address"
            required
            rows={3}
            value={values.businessAddress}
            onChange={(e) => updateField("businessAddress", e.target.value)}
            error={errors.businessAddress}
          />

          <TextField
            id="googleMapsUrl"
            label="Google Maps URL"
            type="url"
            required
            placeholder="https://maps.app.goo.gl/..."
            value={values.googleMapsUrl}
            onChange={(e) => updateField("googleMapsUrl", e.target.value)}
            error={errors.googleMapsUrl}
          />
        </section>

        <section className="space-y-5 border border-ink/20 bg-paper p-5 sm:p-6">
          <div>
            <p className={adminType.eyebrow}>Social Channels</p>
            <h2 className={`mt-1 ${adminType.sectionHeading}`}>Social Links</h2>
          </div>

          <div className="grid gap-4">
            <TextField
              id="instagram"
              label="Instagram URL"
              type="url"
              placeholder="https://instagram.com/..."
              value={values.instagram}
              onChange={(e) => updateField("instagram", e.target.value)}
              error={errors.instagram}
            />
            <TextField
              id="facebook"
              label="Facebook URL"
              type="url"
              placeholder="https://facebook.com/..."
              value={values.facebook}
              onChange={(e) => updateField("facebook", e.target.value)}
              error={errors.facebook}
            />
            <TextField
              id="youtube"
              label="YouTube URL"
              type="url"
              placeholder="https://youtube.com/..."
              value={values.youtube}
              onChange={(e) => updateField("youtube", e.target.value)}
              error={errors.youtube}
            />
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving || !isDirty}>
            {saving ? "Saving changes…" : "Save store profile"}
          </Button>
          {isDirty && (
            <Button type="button" variant="outline" disabled={saving} onClick={handleReset}>
              Discard changes
            </Button>
          )}
        </div>
      </form>

      <aside className="space-y-6 lg:sticky lg:top-6">
        <section className="border border-ink/20 bg-linen/70 p-5 sm:p-6">
          <p className={adminType.eyebrow}>Live Preview</p>
          <h2 className={`mt-1 ${adminType.sectionHeading}`}>Storefront Contact Card</h2>
          <p className="mt-1 text-xs leading-5 text-ink/70">
            Preview of how your published details appear on the Contact page, Footer, and Order Emails.
          </p>

          <dl className="mt-5 space-y-4 border-t border-ink/15 pt-4 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Business</dt>
              <dd className="mt-0.5 font-semibold">{values.businessName || "—"}</dd>
              <dd className="text-xs text-ink/75">{values.tagline || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Website</dt>
              <dd className="mt-0.5 break-all">{values.websiteUrl || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Email</dt>
              <dd className="mt-0.5 break-all">
                {values.supportEmail ? (
                  <a href={`mailto:${values.supportEmail}`} className="underline">
                    {values.supportEmail}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Customer care</dt>
              <dd className="mt-0.5">
                {values.supportPhone ? (
                  <a href={formatPhoneHref(values.supportPhone)} className="underline">
                    {values.supportPhone}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            {previewWhatsappHref && (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">WhatsApp</dt>
                <dd className="mt-0.5">
                  <a href={previewWhatsappHref} target="_blank" rel="noopener noreferrer" className="underline">
                    {values.whatsapp}
                  </a>
                </dd>
              </div>
            )}
            {values.supportHours.trim() && (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Support hours</dt>
                <dd className="mt-0.5">{values.supportHours}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Address</dt>
              <dd className="mt-0.5 leading-6">{values.businessAddress || "—"}</dd>
              {values.googleMapsUrl.trim() && (
                <dd className="mt-1">
                  <a
                    href={values.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold underline"
                  >
                    Open in Google Maps
                  </a>
                </dd>
              )}
            </div>
          </dl>
        </section>
      </aside>
    </div>
  );
}
