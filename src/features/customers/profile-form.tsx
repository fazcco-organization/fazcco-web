"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";

const clientProfileSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120, "Name is too long."),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[0-9+\s-]{10,15}$/.test(v), "Please enter a valid 10-digit mobile number."),
});

export default function ProfileForm({
  initialName,
  initialPhone,
  email,
}: {
  initialName: string;
  initialPhone: string | null;
  email: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSavedMessage(null);
    setFieldErrors({});

    const parsed = clientProfileSchema.safeParse({
      name,
      phone: phone.trim() || undefined,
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

    setSaving(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || "Unable to update profile.");
        setSaving(false);
        return;
      }
      setSavedMessage("Your profile details have been updated.");
      router.refresh();
    } catch {
      setError("Network error while updating profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4" noValidate>
      {error && (
        <p role="alert" className="border border-error/40 bg-white/80 px-4 py-3 text-sm text-error">
          {error}
        </p>
      )}
      {savedMessage && (
        <p role="status" className="border border-olive/35 bg-white/80 px-4 py-3 text-sm text-olive">
          {savedMessage}
        </p>
      )}
      <TextField
        id="profile-name"
        label="Full name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoComplete="name"
        required
        error={fieldErrors.name}
      />
      <div>
        <p className="mb-1.5 block text-sm font-semibold">Email address</p>
        <p className="min-h-12 border border-ink/20 bg-white/40 px-4 py-3 text-base text-ink/80">{email}</p>
      </div>
      <TextField
        id="profile-phone"
        label="Mobile number"
        type="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        autoComplete="tel-national"
        inputMode="tel"
        error={fieldErrors.phone}
      />
      <div className="pt-1">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
