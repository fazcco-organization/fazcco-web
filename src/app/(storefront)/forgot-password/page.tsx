import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import AuthCard from "@/features/auth/auth-card";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false, follow: true } };

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      eyebrow="Account help"
      title="Reset your password"
      intro="Automated password reset emails are not yet enabled because email delivery is not configured on this store."
      footer={
        <Link href="/login" className="font-semibold underline">
          Back to sign in
        </Link>
      }
    >
      <div className="grid gap-4 text-sm leading-6">
        <p className="border border-ink/20 bg-white/70 px-4 py-3">
          We cannot send a reset link by email yet. If you need help recovering access to your account, please reach out to our team—or continue shopping as a guest without signing in.
        </p>
        <LinkButton href="/contact" className="w-full">
          Contact support
        </LinkButton>
        <LinkButton href="/products" variant="outline" className="w-full">
          Continue as guest
        </LinkButton>
      </div>
    </AuthCard>
  );
}
