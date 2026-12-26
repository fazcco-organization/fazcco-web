import type { Metadata } from "next";
import Link from "next/link";
import Badge from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import AccountShell from "@/features/customers/account-shell";
import {
  formatOrderDate,
  formatStatusLabel,
  orderStatusTone,
  paymentStatusTone,
} from "@/features/orders/components/order-badges";
import { listCustomerOrders } from "@/features/orders/service";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Your orders", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

export default async function AccountOrdersPage() {
  const customer = await getOptionalCustomer();
  if (!customer) {
    return <AccountShell active="/account/orders" title="Order history" />;
  }

  const orders = await listCustomerOrders(customer.id);

  return (
    <AccountShell active="/account/orders" title="Order history" customer={customer}>
      {orders.length === 0 ? (
        <div className="border border-ink/20 bg-white/50 px-6 py-10 text-center">
          <h2 className="font-display text-2xl">No orders yet</h2>
          <p className="mt-2 text-sm text-ink/75">When you place an order while signed in, it will appear here.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <LinkButton href="/products">Shop products</LinkButton>
            <LinkButton href="/track-order" variant="outline">
              Track a guest order
            </LinkButton>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          {orders.map((order) => (
            <article
              key={order.publicId}
              className="flex flex-wrap items-center justify-between gap-4 border border-ink/20 bg-white/50 p-5"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/account/orders/${encodeURIComponent(order.orderNumber)}`} className="font-display text-xl underline">
                    {order.orderNumber}
                  </Link>
                  <Badge tone={orderStatusTone(order.status)}>{formatStatusLabel(order.status)}</Badge>
                  <Badge tone={paymentStatusTone(order.paymentStatus)}>{formatStatusLabel(order.paymentStatus)}</Badge>
                </div>
                <p className="text-sm text-ink/75">Placed on {formatOrderDate(order.createdAt)}</p>
              </div>
              <div className="flex items-center gap-4">
                <p className="font-display text-xl">{formatMoney(order.totalPaise)}</p>
                <LinkButton href={`/account/orders/${encodeURIComponent(order.orderNumber)}`} variant="outline">
                  View details
                </LinkButton>
              </div>
            </article>
          ))}
        </div>
      )}
    </AccountShell>
  );
}
