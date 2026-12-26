import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandWordmark } from "@/components/ui/brand-logo";
import AuthCard from "@/features/auth/auth-card";
import { sanitizeNextPath } from "@/features/auth/redirect-utils";
import RegisterForm from "@/features/auth/register-form";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";

export const metadata: Metadata = { title: "Create an account", robots: { index: false, follow: true } };

export const dynamic = "force-dynamic";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const customer = await getOptionalCustomer();
  if (customer) {
    redirect(sanitizeNextPath(next));
  }

  return (
    <AuthCard
      eyebrow={
        <>
          Join <BrandWordmark />
        </>
      }
      title="Create an account"
      intro="Save addresses, check out faster and follow your orders."
      footer={
        <>
          Already registered?{" "}
          <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="font-semibold underline">
            Sign in
          </Link>
          . You can also{" "}
          <Link href="/products" className="font-semibold underline">
            shop as a guest
          </Link>
          .
        </>
      }
    >
      <RegisterForm nextPath={next} />
    </AuthCard>
  );
}
