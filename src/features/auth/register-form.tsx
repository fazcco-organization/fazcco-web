"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextField } from "@/components/ui/fields";
import { useBag } from "@/features/cart/bag-context";
import { syncBagWithServerCart } from "@/features/cart/sync-cart";
import { sanitizeNextPath } from "./redirect-utils";

const clientRegisterSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120, "Name is too long."),
    email: z.string().trim().email("Please enter a valid email address.").max(255),
    phone: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || /^[0-9+\s-]{10,15}$/.test(v), "Please enter a valid 10-digit mobile number."),
    password: z.string().min(8, "Password must be at least 8 characters.").max(128, "Password is too long."),
    confirmPassword: z.string().min(1, "Please confirm your password."),
    terms: z.literal(true, { error: "Please agree to the terms and privacy policy." }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export default function RegisterForm({ nextPath }: { nextPath?: string }) {
  const router = useRouter();
  const bag = useBag();
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const form = new FormData(e.currentTarget);
    const raw = {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      phone: String(form.get("phone") ?? "").trim() || undefined,
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
      terms: form.get("terms") === "on",
    };

    const parsed = clientRegisterSchema.safeParse(raw);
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
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone,
          password: parsed.data.password,
          confirmPassword: parsed.data.confirmPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const details = data?.error?.details as Record<string, string[]> | undefined;
        if (details) {
          const nextFieldErrs: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(details)) {
            if (msgs?.[0]) nextFieldErrs[k] = msgs[0];
          }
          setFieldErrors(nextFieldErrs);
        }
        setFormError(data?.error?.message || "Unable to create account. Please review your details.");
        setSubmitting(false);
        return;
      }

      await syncBagWithServerCart(bag);
      router.push(sanitizeNextPath(nextPath));
      router.refresh();
    } catch {
      setFormError("Network error while creating your account. Please try again.");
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
      <TextField id="name" label="Full name" autoComplete="name" required error={fieldErrors.name} />
      <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required error={fieldErrors.email} />
      <TextField id="phone" label="Mobile number" type="tel" autoComplete="tel-national" inputMode="tel" error={fieldErrors.phone} />
      <TextField
        id="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
        error={fieldErrors.password}
      />
      <TextField
        id="confirmPassword"
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        error={fieldErrors.confirmPassword}
      />
      <div>
        <CheckboxField id="terms" required>
          I agree to the{" "}
          <Link href="/terms" className="underline">
            terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy-policy" className="underline">
            privacy policy
          </Link>
          .
        </CheckboxField>
        {fieldErrors.terms && (
          <p role="alert" className="mt-1 text-sm text-error">
            {fieldErrors.terms}
          </p>
        )}
      </div>
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? "Creating account..." : "Create account"}
      </Button>
    </form>
  );
}
