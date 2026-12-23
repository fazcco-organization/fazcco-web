import type { Metadata } from "next";
import Link from "next/link";
import PendingForm from "@/components/shared/pending-form";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import AuthCard from "@/features/auth/auth-card";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: true } };

export default function LoginPage() {
  return (
    <AuthCard eyebrow="Welcome back" title="Sign in" footer={<>New to FAZCCO? <Link href="/register" className="font-semibold underline">Create an account</Link>. You can also <Link href="/products" className="font-semibold underline">shop as a guest</Link>.</>}>
      <PendingForm className="grid gap-4" notice="Accounts aren't open yet. Nothing was sent.">
        <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required />
        <TextField id="password" label="Password" type="password" autoComplete="current-password" required minLength={8} />
        <Button type="submit" className="w-full">Sign in</Button>
        <Link href="/forgot-password" className="inline-flex min-h-11 items-center justify-center text-sm underline">Forgot your password?</Link>
      </PendingForm>
    </AuthCard>
  );
}
