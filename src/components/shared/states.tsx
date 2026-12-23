import Link from "next/link";
import Icon, { type IconName } from "@/components/ui/icon";
import { LinkButton } from "@/components/ui/button";
import type { ReactNode } from "react";

type StateProps = {
  title: string;
  children?: ReactNode;
  icon?: IconName;
  action?: { href: string; label: string };
  tone?: "neutral" | "error";
  className?: string;
};

/** Shared empty / error / unavailable panel. */
export function StatePanel({ title, children, icon = "bag", action, tone = "neutral", className = "" }: StateProps) {
  return (
    <div role={tone === "error" ? "alert" : undefined} className={`mx-auto flex max-w-xl flex-col items-center px-2 py-14 text-center ${className}`}>
      <Icon name={icon} className={`mb-4 size-9 ${tone === "error" ? "text-error" : ""}`} />
      <h2 className="font-display text-2xl leading-tight sm:text-3xl">{title}</h2>
      {children && <div className="mt-3 text-sm leading-6">{children}</div>}
      {action && <LinkButton href={action.href} className="mt-6">{action.label} <Icon name="arrow" /></LinkButton>}
    </div>
  );
}

export function CatalogueUnavailable() {
  return (
    <StatePanel icon="alert" tone="error" title="Our catalogue is unavailable right now" action={{ href: "/contact", label: "Contact us" }}>
      <p>We couldn&apos;t load products. Please try again in a few minutes.</p>
    </StatePanel>
  );
}

export function CatalogueError() {
  return (
    <StatePanel icon="alert" tone="error" title="Something went wrong loading products" action={{ href: "/products", label: "Try again" }}>
      <p>The request failed. Nothing is wrong with your bag.</p>
    </StatePanel>
  );
}

export function Breadcrumbs({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-sm">
      <ol className="flex flex-wrap items-center gap-x-2">
        {items.map((item, i) => (
          <li key={item.label} className="flex items-center gap-2">
            {item.href ? <Link href={item.href} className="inline-flex min-h-11 items-center hover:underline">{item.label}</Link> : <span aria-current="page" className="font-semibold">{item.label}</span>}
            {i < items.length - 1 && <Icon name="chevron" className="size-3.5" />}
          </li>
        ))}
      </ol>
    </nav>
  );
}
