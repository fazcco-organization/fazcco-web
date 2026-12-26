"use client";

import { useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { Button, LinkButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";

const clientResetSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters.").max(128, "Password is too long."),
    confirmPassword: z.string().min(1, "Please confirm your new password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export default function ResetPasswordForm({ token }: { token?: string }) {
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (!token?.trim()) {
    return (
      <div className="grid gap-4 text-sm leading-6">
        <p className="border border-ink/20 bg-white/70 px-4 py-3">
          A valid password reset token link is required to choose a new password. Automated reset email delivery is not configured yet—please contact support if you need help accessing your account.
        </p>
        <LinkButton href="/login" variant="outline" className="w-full">
          Back to sign in
        </LinkButton>
      </div>
    );
  }

  if (successMessage) {
    return (
      <div className="grid gap-4 text-sm leading-6">
        <p role="status" className="border border-olive/35 bg-white/80 px-4 py-3 text-olive">
          {successMessage}
        </p>
        <LinkButton href="/login" className="w-full">
          Sign in with new password
        </LinkButton>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const form = new FormData(e.currentTarget);
    const parsed = clientResetSchema.safeParse({
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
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
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token!.trim(), password: parsed.data.password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data?.error?.message || "Unable to reset your password. The link may have expired.");
        setSubmitting(false);
        return;
      }

      setSuccessMessage(data?.message || "Your password has been updated. Please sign in again.");
    } catch {
      setFormError("Network error while updating your password. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4" noValidate>
      {formError && (
        <p role="alert" className="border border-error/40 bg-white/80 px-4 py-3 text-sm text-error">
          {formError}
        </p>
      )}
      <TextField
        id="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
        error={fieldErrors.password}
      />
      <TextField
        id="confirmPassword"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        error={fieldErrors.confirmPassword}
      />
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? "Updating password..." : "Update password"}
      </Button>
      <Link href="/login" className="inline-flex min-h-11 items-center justify-center text-sm underline">
        Back to sign in
      </Link>
    </form>
  );
}
