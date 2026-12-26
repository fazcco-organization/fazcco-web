import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AuthCard from "@/features/auth/auth-card";
import LoginForm from "@/features/auth/login-form";
import { sanitizeNextPath } from "@/features/auth/redirect-utils";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: true } };

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const customer = await getOptionalCustomer();
  if (customer) {
    redirect(sanitizeNextPath(next));
  }

  return (
    <AuthCard
      eyebrow="Welcome back"
      title="Sign in"
      footer={
        <>
          New to FAZCCO?{" "}
          <Link href={next ? `/register?next=${encodeURIComponent(next)}` : "/register"} className="font-semibold underline">
            Create an account
          </Link>
          . You can also{" "}
          <Link href="/products" className="font-semibold underline">
            shop as a guest
          </Link>
          .
        </>
      }
    >
      <LoginForm nextPath={next} />
    </AuthCard>
  );
}
