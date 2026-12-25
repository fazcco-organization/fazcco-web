import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Butterfly from "@/components/ui/butterfly";
import AdminLoginForm from "@/features/admin/admin-login-form";
import { getCurrentAdmin } from "@/lib/auth/admin-auth";
import { isDatabaseConfigured } from "@/lib/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Sign In",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  if (isDatabaseConfigured()) {
    let admin = null;
    try {
      admin = await getCurrentAdmin();
    } catch {
      admin = null;
    }
    if (admin) {
      redirect("/admin");
    }
  }

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-linen px-4 py-10 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex flex-col items-start">
          <Link href="/" className="inline-flex items-center gap-2 font-editorial text-4xl tracking-[-.07em] text-ink">
            <Butterfly className="w-9 text-gold" />
            fazcco
          </Link>
          <p className="mt-4 text-xs font-semibold uppercase tracking-[.2em] text-olive">Admin Console</p>
          <h1 className="mt-2 font-display text-4xl leading-tight tracking-[-.03em]">Sign in</h1>
          <p className="mt-2 text-sm leading-6 text-ink/80">
            Authorized staff only. Sign in with your administrator credentials.
          </p>
        </div>

        <div className="border border-ink/15 bg-paper p-5 sm:p-7">
          <AdminLoginForm />
        </div>

        <p className="mt-6 text-center text-sm text-ink/75">
          <Link href="/" className="underline hover:text-olive">
            Return to storefront
          </Link>
        </p>
      </div>
    </div>
  );
}
