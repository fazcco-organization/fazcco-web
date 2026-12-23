import type { Metadata } from "next";
import Link from "next/link";
import PendingForm from "@/components/shared/pending-form";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import AuthCard from "@/features/auth/auth-card";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false, follow: false } };

export default function ResetPasswordPage() {
  return (
    <AuthCard eyebrow="Account help" title="Choose a new password" intro="Pick a new password of at least 8 characters." footer={<Link href="/login" className="font-semibold underline">Back to sign in</Link>}>
      <PendingForm className="grid gap-4" notice="Password reset isn't available yet. Nothing was changed.">
        <TextField id="password" label="New password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
        <TextField id="confirmPassword" label="Confirm new password" type="password" autoComplete="new-password" required minLength={8} />
        <Button type="submit" className="w-full">Update password</Button>
      </PendingForm>
    </AuthCard>
  );
}
