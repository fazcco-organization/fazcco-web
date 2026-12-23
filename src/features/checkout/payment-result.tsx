import type { ReactNode } from "react";
import { LinkButton } from "@/components/ui/button";
import Icon, { type IconName } from "@/components/ui/icon";
import { frameClass } from "@/components/layout/page-frame";

type Kind = "success" | "failed" | "pending";

const content: Record<Kind, { icon: IconName; eyebrow: string; title: string; tone: string }> = {
  success: { icon: "check", eyebrow: "Order confirmed", title: "Thank you for your order", tone: "bg-success text-white" },
  failed: { icon: "alert", eyebrow: "Payment unsuccessful", title: "Your payment didn't go through", tone: "bg-error text-white" },
  pending: { icon: "clock", eyebrow: "Payment pending", title: "We're confirming your payment", tone: "bg-gold text-white" },
};

/**
 * Presentation for post-payment outcomes. The page that renders this MUST derive `kind`
 * from the server-side order/payment record (verified signature or webhook), never from
 * a query string or frontend callback. Wired up in Phase 2/4.
 */
export default function PaymentResult({ kind, orderNumber, children }: { kind: Kind; orderNumber?: string; children?: ReactNode }) {
  const c = content[kind];
  return (
    <div className={`${frameClass} py-14 sm:py-24`}>
      <div className="mx-auto max-w-2xl text-center">
        <span className={`mx-auto grid size-16 place-items-center rounded-full ${c.tone}`}><Icon name={c.icon} className="size-8" /></span>
        <p className="mt-6 text-sm font-semibold uppercase tracking-[.2em] text-olive">{c.eyebrow}</p>
        <h1 className="mt-3 font-display text-[clamp(2rem,5vw,3.75rem)] leading-tight [overflow-wrap:anywhere]">{c.title}</h1>
        {orderNumber && <p className="mt-4 text-sm">Order reference: <strong className="font-semibold">{orderNumber}</strong></p>}
        <div className="mt-5 text-sm leading-6">{children}</div>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          {kind === "failed" ? <LinkButton href="/checkout">Try payment again</LinkButton> : <LinkButton href="/track-order">Track your order</LinkButton>}
          <LinkButton href="/products" variant="outline">Continue shopping</LinkButton>
        </div>
      </div>
    </div>
  );
}

export const safeOrderRef = (v: string | undefined) => (v && /^[A-Za-z0-9-]{4,32}$/.test(v) ? v : undefined);
