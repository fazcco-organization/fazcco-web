import Link from "next/link";
import type { ReactNode } from "react";
import { PageFrame } from "@/components/layout/page-frame";
import { LinkButton } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import LogoutButton from "./logout-button";

const tabs = [
  { href: "/account", label: "Overview" },
  { href: "/account/orders", label: "Orders" },
  { href: "/account/addresses", label: "Addresses" },
];

type AccountCustomerSummary = {
  name: string;
  email: string;
};

/** Account area layout (sub-navigation + content). Shows the signed-out gate when unauthenticated. */
export default function AccountShell({
  active,
  title,
  customer,
  children,
}: {
  active: string;
  title: string;
  customer?: AccountCustomerSummary | null;
  children?: ReactNode;
}) {
  return (
    <PageFrame eyebrow="Your account" title={title}>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Account sections" className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={t.href === active ? "page" : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full border border-olive/30 px-4 text-sm font-semibold ${t.href === active ? "bg-olive text-white" : "hover:bg-paper"}`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        {customer && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-ink/75">{customer.email}</span>
            <LogoutButton />
          </div>
        )}
      </div>
      <div className="mt-8">{children ?? <SignInRequired />}</div>
    </PageFrame>
  );
}

export function SignInRequired() {
  return (
    <div className="mx-auto max-w-xl border border-ink/20 bg-white/40 px-5 py-10 text-center sm:px-8">
      <Icon name="user" className="mx-auto mb-4 size-9" />
      <h2 className="font-display text-2xl">Sign in to continue</h2>
      <p className="mt-3 text-sm leading-6">
        Sign in to see your orders, saved addresses and details. Ordered as a guest? You can still follow your order with your order number and email.
      </p>
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <LinkButton href="/login">Sign in</LinkButton>
        <LinkButton href="/register" variant="outline">
          Create an account
        </LinkButton>
        <LinkButton href="/track-order" variant="outline">
          Track an order
        </LinkButton>
      </div>
    </div>
  );
}
