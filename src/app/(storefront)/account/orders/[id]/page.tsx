import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Badge from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import AccountShell from "@/features/customers/account-shell";
import {
  formatOrderDateTime,
  formatStatusLabel,
  orderStatusTone,
  paymentStatusTone,
} from "@/features/orders/components/order-badges";
import OrderTimeline from "@/features/orders/order-timeline";
import { getCustomerOrderByNumber } from "@/features/orders/service";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";
import type { OrderStatus } from "@/lib/db/schema/commerce";
import { NotFoundError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Order details", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

const STAGE_INDEX: Partial<Record<OrderStatus, number>> = {
  pending_payment: 0,
  confirmed: 1,
  processing: 2,
  packed: 3,
  shipped: 4,
  out_for_delivery: 5,
  delivered: 6,
};

export default async function AccountOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const customer = await getOptionalCustomer();
  if (!customer) {
    return <AccountShell active="/account/orders" title="Order details" />;
  }

  const { id } = await params;
  let order;
  try {
    order = await getCustomerOrderByNumber(customer.id, decodeURIComponent(id));
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }

  return (
    <AccountShell active="/account/orders" title={`Order ${order.orderNumber}`} customer={customer}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={orderStatusTone(order.status)}>{formatStatusLabel(order.status)}</Badge>
          <Badge tone={paymentStatusTone(order.paymentStatus)}>{formatStatusLabel(order.paymentStatus)}</Badge>
          <span className="text-sm text-ink/75">Placed {formatOrderDateTime(order.createdAt)}</span>
        </div>
        <LinkButton href="/account/orders" variant="outline">
          Back to orders
        </LinkButton>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
            <h2 className="font-display text-2xl">Items</h2>
            <ul className="mt-4 divide-y divide-ink/15">
              {order.items.map((item, idx) => (
                <li key={`${item.sku}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
                  <div>
                    <Link href={`/products/${encodeURIComponent(item.productSlug)}`} className="font-semibold underline">
                      {item.productName}
                    </Link>
                    <p className="text-ink/75">
                      {item.variantLabel} · Qty {item.quantity} · {formatMoney(item.unitPricePaise)} each
                    </p>
                  </div>
                  <p className="font-semibold">{formatMoney(item.lineTotalPaise)}</p>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-2 border-t border-ink/15 pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink/75">Subtotal</dt>
                <dd>{formatMoney(order.subtotalPaise)}</dd>
              </div>
              {order.discountPaise > 0 && (
                <div className="flex justify-between text-olive">
                  <dt>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</dt>
                  <dd>-{formatMoney(order.discountPaise)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink/75">Shipping</dt>
                <dd>{order.shippingPaise === 0 ? "Free" : formatMoney(order.shippingPaise)}</dd>
              </div>
              {order.taxPaise > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink/75">Tax</dt>
                  <dd>{formatMoney(order.taxPaise)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-ink/15 pt-2 font-display text-xl">
                <dt>Total</dt>
                <dd>{formatMoney(order.totalPaise)}</dd>
              </div>
            </dl>
          </section>

          {(order.courierName || order.trackingId || order.trackingUrl || order.estimatedDeliveryDate) && (
            <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
              <h2 className="font-display text-2xl">Shipping &amp; Tracking</h2>
              <dl className="mt-3 space-y-1.5 text-sm">
                {order.courierName && (
                  <div>
                    <dt className="inline text-ink/75">Courier: </dt>
                    <dd className="inline font-semibold">{order.courierName}</dd>
                  </div>
                )}
                {order.trackingId && (
                  <div>
                    <dt className="inline text-ink/75">Tracking ID: </dt>
                    <dd className="inline font-mono text-xs font-semibold">{order.trackingId}</dd>
                  </div>
                )}
                {order.estimatedDeliveryDate && (
                  <div>
                    <dt className="inline text-ink/75">Estimated Delivery: </dt>
                    <dd className="inline">{order.estimatedDeliveryDate}</dd>
                  </div>
                )}
                {order.trackingUrl && (
                  <div className="pt-1">
                    <a
                      href={order.trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-olive underline"
                    >
                      Track shipment with courier
                    </a>
                  </div>
                )}
              </dl>
            </section>
          )}

          {order.shippingAddress && (
            <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
              <h2 className="font-display text-2xl">Shipping address</h2>
              <p className="mt-3 text-sm leading-6">
                <strong>{order.shippingAddress.fullName}</strong>
                <br />
                {order.shippingAddress.line1}
                {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}
                <br />
                {order.shippingAddress.city}, {order.shippingAddress.district}
                <br />
                {order.shippingAddress.stateName} – {order.shippingAddress.pincode}
                <br />
                Phone: {order.shippingAddress.phone} · Email: {order.shippingAddress.email}
              </p>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
            <h2 className="font-display text-2xl">Order progress</h2>
            <div className="mt-5">
              <OrderTimeline current={STAGE_INDEX[order.status]} />
            </div>
          </section>

          {order.statusHistory.length > 0 && (
            <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
              <h2 className="font-display text-2xl">Updates</h2>
              <ul className="mt-4 space-y-3 text-sm">
                {order.statusHistory.map((h, i) => (
                  <li key={`${h.toStatus}-${i}`} className="border-l-2 border-olive/40 pl-3">
                    <p className="font-semibold capitalize">{formatStatusLabel(h.toStatus)}</p>
                    {h.note && <p className="text-ink/80">{h.note}</p>}
                    <p className="text-xs text-ink/60">{formatOrderDateTime(h.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </AccountShell>
  );
}
