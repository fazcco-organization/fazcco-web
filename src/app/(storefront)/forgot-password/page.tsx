import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import AuthCard from "@/features/auth/auth-card";
import { getStoreProfile } from "@/features/settings/service";
import { formatPhoneHref } from "@/features/settings/store-profile";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false, follow: true } };

export default async function ForgotPasswordPage() {
  const profile = await getStoreProfile();

  return (
    <AuthCard
      eyebrow="Account help"
      title="Reset your password"
      intro="Automated password reset emails are not yet enabled. Contact our customer care team for assistance."
      footer={
        <Link href="/login" className="font-semibold underline">
          Back to sign in
        </Link>
      }
    >
      <div className="grid gap-4 text-sm leading-6">
        <div className="border border-ink/20 bg-white/70 px-4 py-3 space-y-2">
          <p>
            If you need help recovering access to your account, reach out to us directly or continue shopping as a guest without signing in.
          </p>
          <p className="text-xs text-ink/80">
            Email:{" "}
            <a href={`mailto:${profile.supportEmail}`} className="font-semibold underline">
              {profile.supportEmail}
            </a>
            {" · "}
            Phone:{" "}
            <a href={formatPhoneHref(profile.supportPhone)} className="font-semibold underline">
              {profile.supportPhone}
            </a>
          </p>
        </div>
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
