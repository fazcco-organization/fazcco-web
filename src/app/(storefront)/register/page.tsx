import type { Metadata } from "next";
import Link from "next/link";
import PendingForm from "@/components/shared/pending-form";
import { BrandWordmark } from "@/components/ui/brand-logo";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextField } from "@/components/ui/fields";
import AuthCard from "@/features/auth/auth-card";

export const metadata: Metadata = { title: "Create an account", robots: { index: false, follow: true } };

export default function RegisterPage() {
  return (
    <AuthCard eyebrow={<>Join <BrandWordmark /></>} title="Create an account" intro="Save addresses, check out faster and follow your orders." footer={<>Already registered? <Link href="/login" className="font-semibold underline">Sign in</Link></>}>
      <PendingForm className="grid gap-4" notice="Accounts aren't open yet. Nothing was sent.">
        <TextField id="name" label="Full name" autoComplete="name" required />
        <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required />
        <TextField id="phone" label="Mobile number" type="tel" autoComplete="tel-national" inputMode="tel" />
        <TextField id="password" label="Password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
        <CheckboxField id="terms" required>I agree to the <Link href="/terms" className="underline">terms</Link> and <Link href="/privacy-policy" className="underline">privacy policy</Link>.</CheckboxField>
        <Button type="submit" className="w-full">Create account</Button>
      </PendingForm>
    </AuthCard>
  );
}
