import type { Metadata } from "next";
import Link from "next/link";
import AuthCard from "@/features/auth/auth-card";
import ResetPasswordForm from "@/features/auth/reset-password-form";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;

  return (
    <AuthCard
      eyebrow="Account help"
      title="Choose a new password"
      intro="Pick a new password of at least 8 characters."
      footer={
        <Link href="/login" className="font-semibold underline">
          Back to sign in
        </Link>
      }
    >
      <ResetPasswordForm token={token} />
    </AuthCard>
  );
}
