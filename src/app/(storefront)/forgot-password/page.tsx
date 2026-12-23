import type { Metadata } from "next";
import Link from "next/link";
import PendingForm from "@/components/shared/pending-form";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import AuthCard from "@/features/auth/auth-card";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false, follow: true } };

export default function ForgotPasswordPage() {
  return (
    <AuthCard eyebrow="Account help" title="Reset your password" intro="Enter your email and we'll send you a link to choose a new password if an account exists." footer={<Link href="/login" className="font-semibold underline">Back to sign in</Link>}>
      <PendingForm className="grid gap-4" notice="Password reset isn't available yet. Nothing was sent.">
        <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required />
        <Button type="submit" className="w-full">Send reset link</Button>
      </PendingForm>
    </AuthCard>
  );
}
