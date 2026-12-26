"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { useBag } from "@/features/cart/bag-context";
import { sanitizeNextPath } from "./redirect-utils";

const clientLoginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

type ServerCartItem = {
  variantId: string;
  productSlug: string;
  name: string;
  variantLabel: string;
  unitPricePaise: number;
  packStyle: string;
  tint: string;
  imageUrl: string | null;
  quantity: number;
};

export default function LoginForm({ nextPath }: { nextPath?: string }) {
  const router = useRouter();
  const bag = useBag();
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function syncServerCartIfMissing() {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const items: ServerCartItem[] = Array.isArray(data?.cart?.items) ? data.cart.items : [];
      const existingIds = new Set(bag.lines.map((l) => l.variantId));
      for (const item of items) {
        if (!existingIds.has(item.variantId)) {
          bag.add(
            {
              variantId: item.variantId,
              productSlug: item.productSlug,
              name: item.name,
              variantLabel: item.variantLabel,
              displayPricePaise: item.unitPricePaise,
              packStyle: item.packStyle,
              tint: item.tint,
              imageUrl: item.imageUrl ?? undefined,
            },
            item.quantity,
          );
        }
      }
    } catch {
      /* Preserve existing LocalStorage bag even if server cart sync is unavailable */
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const form = new FormData(e.currentTarget);
    const raw = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };

    const parsed = clientLoginSchema.safeParse(raw);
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
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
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
        setFormError(data?.error?.message || "Unable to sign in. Please check your credentials.");
        setSubmitting(false);
        return;
      }

      await syncServerCartIfMissing();
      router.push(sanitizeNextPath(nextPath));
      router.refresh();
    } catch {
      setFormError("Network error while signing in. Please try again.");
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
        id="email"
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        error={fieldErrors.email}
      />
      <TextField
        id="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        error={fieldErrors.password}
      />
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? "Signing in..." : "Sign in"}
      </Button>
      <Link href="/forgot-password" className="inline-flex min-h-11 items-center justify-center text-sm underline">
        Forgot your password?
      </Link>
    </form>
  );
}
