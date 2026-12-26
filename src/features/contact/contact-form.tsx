"use client";

import { useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";

const clientContactSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120, "Full name is too long."),
  email: z.string().trim().email("Please enter a valid email address.").max(255),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[0-9+\s-]{10,15}$/.test(v), "Please enter a valid 10-digit mobile number."),
  subject: z.string().trim().min(3, "Subject must be at least 3 characters.").max(160, "Subject is too long."),
  message: z.string().trim().min(10, "Message must be at least 10 characters.").max(2000, "Message must be 2000 characters or fewer."),
});

export default function ContactForm({ emailConfigured }: { emailConfigured: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current) return;

    setFormError(null);
    setSuccessMessage(null);
    setFieldErrors({});

    const form = new FormData(e.currentTarget);
    const raw = {
      fullName: String(form.get("fullName") ?? ""),
      email: String(form.get("email") ?? ""),
      phone: String(form.get("phone") ?? "").trim() || undefined,
      subject: String(form.get("subject") ?? ""),
      message: String(form.get("message") ?? ""),
    };

    const parsed = clientContactSchema.safeParse(raw);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_root");
        if (!errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok !== true) {
        const details = data?.error?.details as Record<string, string[]> | undefined;
        if (details) {
          const nextFieldErrs: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(details)) {
            if (msgs?.[0]) nextFieldErrs[k] = msgs[0];
          }
          setFieldErrors(nextFieldErrs);
        }
        setFormError(data?.error?.message || "Unable to send your message right now.");
        return;
      }

      setSuccessMessage(data?.message || "Thank you. Your message has been sent.");
      formRef.current?.reset();
    } catch {
      setFormError("Network error while sending your message. Please try again.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="grid gap-4" noValidate>
      {!emailConfigured && (
        <div role="note" className="border border-ink/25 bg-stone px-4 py-3 text-sm leading-6 text-ink">
          <p className="font-semibold">Online message delivery is not configured yet</p>
          <p className="mt-1 text-ink/80">
            Email sending is awaiting Brevo configuration on the server. Submitting this form will not pretend your message was sent.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="fullName"
          label="Full name"
          autoComplete="name"
          required
          error={fieldErrors.fullName}
          className="sm:col-span-2"
        />
        <TextField
          id="email"
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          error={fieldErrors.email}
        />
        <TextField
          id="phone"
          label="Phone number"
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          hint="10-digit mobile number if you prefer a call back."
          error={fieldErrors.phone}
        />
        <TextField
          id="subject"
          label="Subject"
          autoComplete="off"
          required
          hint="Include your order number if asking about an order."
          error={fieldErrors.subject}
          className="sm:col-span-2"
        />
        <TextAreaField
          id="message"
          label="Message"
          required
          minLength={10}
          maxLength={2000}
          error={fieldErrors.message}
          className="sm:col-span-2"
        />
      </div>

      {formError && (
        <p role="alert" className="border border-error/40 bg-white/80 px-4 py-3 text-sm text-error">
          {formError}
        </p>
      )}

      {successMessage && (
        <p role="status" className="border border-success/40 bg-white/80 px-4 py-3 text-sm text-success">
          {successMessage}
        </p>
      )}

      <Button type="submit" className="mt-1 w-full sm:w-auto sm:justify-self-start" disabled={submitting}>
        {submitting ? "Sending message..." : "Send message"} <Icon name="arrow" />
      </Button>
    </form>
  );
}
