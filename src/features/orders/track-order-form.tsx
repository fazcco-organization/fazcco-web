"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import OrderTimeline, {
  mapOrderStatusToStageIndex,
  TERMINAL_ORDER_STATUSES,
} from "@/features/orders/order-timeline";
import { formatMoney } from "@/lib/money";

type TrackedOrder = {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  totalPaise: number;
  createdAt: string;
  courierName: string | null;
  trackingId: string | null;
  trackingUrl: string | null;
  estimatedDeliveryDate: string | null;
  destination: { city: string; stateName: string } | null;
  items: {
    productName: string;
    variantLabel: string;
    quantity: number;
    lineTotalPaise: number;
  }[];
  statusHistory: {
    toStatus: string;
    note: string | null;
    createdAt: string;
  }[];
};

export default function TrackOrderForm({ initialOrderNumber = "" }: { initialOrderNumber?: string }) {
  const [orderNumber, setOrderNumber] = useState(initialOrderNumber);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<TrackedOrder | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOrder(null);
    setLoading(true);
    try {
      const res = await fetch("/api/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: orderNumber.trim(), email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || "We could not find an order matching those details.");
      }
      setOrder(data.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not look up order.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid max-w-md gap-6">
      <form className="grid gap-4" onSubmit={onSubmit}>
        <TextField
          id="orderNumber"
          label="Order number"
          required
          autoComplete="off"
          autoCapitalize="characters"
          value={orderNumber}
          onChange={(e) => setOrderNumber(e.target.value)}
          placeholder="e.g. FZC-20261225-XXXXXX"
        />
        <TextField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" disabled={loading}>
          {loading ? "Looking up…" : "Track order"}
        </Button>
      </form>

      {error && (
        <p role="alert" className="border border-error/40 bg-error/10 p-3 text-sm text-error">
          {error}
        </p>
      )}

      {order && (
        <div className="border border-ink/20 bg-white/50 p-5 text-sm">
          <p className="font-display text-xl">{order.orderNumber}</p>
          <p className="mt-1">
            Status: <strong className="uppercase">{order.status.replace(/_/g, " ")}</strong> · Payment:{" "}
            <strong className="uppercase">{order.paymentStatus}</strong>
          </p>
          {order.destination && (
            <p className="mt-1">
              Destination: {order.destination.city}, {order.destination.stateName}
            </p>
          )}
          {TERMINAL_ORDER_STATUSES.has(order.status.toLowerCase()) ? (
            <div role="status" className="mt-4 border border-error/30 bg-error/5 p-3 text-xs leading-5 text-error">
              This order is marked as <strong>{order.status.replace(/_/g, " ")}</strong>. If you need assistance, please reach out via our Contact page with your order number.
            </div>
          ) : (
            <div className="mt-4 border-t border-ink/15 pt-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-olive">Order Progress</p>
              <OrderTimeline current={mapOrderStatusToStageIndex(order.status, order.paymentStatus)} />
            </div>
          )}
          {(order.courierName || order.trackingId || order.trackingUrl || order.estimatedDeliveryDate) && (
            <div className="mt-4 space-y-1 border-t border-ink/15 pt-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-olive">Shipping &amp; Tracking</p>
              {order.courierName && (
                <p>
                  Courier: <strong>{order.courierName}</strong>
                </p>
              )}
              {order.trackingId && (
                <p>
                  Tracking ID: <code className="bg-linen px-1.5 py-0.5 font-mono text-xs font-semibold">{order.trackingId}</code>
                </p>
              )}
              {order.estimatedDeliveryDate && <p>Estimated Delivery: {order.estimatedDeliveryDate}</p>}
              {order.trackingUrl && (
                <p>
                  <a
                    href={order.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-olive underline"
                  >
                    Track shipment with courier
                  </a>
                </p>
              )}
            </div>
          )}
          <ul className="mt-4 space-y-2 border-t border-ink/15 pt-3">
            {order.items.map((item, idx) => (
              <li key={idx} className="flex justify-between gap-3">
                <span>
                  {item.productName} ({item.variantLabel}) × {item.quantity}
                </span>
                <span className="font-semibold">{formatMoney(item.lineTotalPaise)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-ink/15 pt-3 font-semibold">
            <span>Total</span>
            <span>{formatMoney(order.totalPaise)}</span>
          </p>
        </div>
      )}
    </div>
  );
}
