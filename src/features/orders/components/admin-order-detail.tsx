"use client";

import { useState } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextAreaField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";
import { ConfirmDialog } from "@/components/ui/modal";
import type { OrderStatus } from "@/lib/db/schema/commerce";
import { formatMoney } from "@/lib/money";
import type { AdminOrderDetailDto } from "../admin-service";
import OrderTimeline from "../order-timeline";
import { formatOrderDateTime, formatStatusLabel, orderStatusTone, paymentStatusTone } from "./order-badges";

function statusToTimelineIndex(status: OrderStatus): number | undefined {
  switch (status) {
    case "pending_payment":
      return 0;
    case "confirmed":
      return 1;
    case "processing":
      return 2;
    case "packed":
      return 3;
    case "shipped":
      return 4;
    case "out_for_delivery":
      return 5;
    case "delivered":
      return 6;
    default:
      return undefined;
  }
}

export default function AdminOrderDetail({
  initialOrder,
  canWrite,
  backHref = "/admin/orders",
}: {
  initialOrder: AdminOrderDetailDto;
  canWrite: boolean;
  backHref?: string;
}) {
  const [order, setOrder] = useState<AdminOrderDetailDto>(initialOrder);
  const [selectedStatus, setSelectedStatus] = useState<string>(initialOrder.allowedNextStatuses[0] ?? "");
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const effectiveSelectedStatus = order.allowedNextStatuses.includes(selectedStatus as OrderStatus)
    ? selectedStatus
    : (order.allowedNextStatuses[0] ?? "");

  async function refreshOrderDetail() {
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}`);
      if (!res.ok) return;
      const json = (await res.json()) as { order?: AdminOrderDetailDto };
      if (json.order) {
        setOrder(json.order);
        setSelectedStatus(json.order.allowedNextStatuses[0] ?? "");
      }
    } catch {
      // Best-effort refresh after conflict
    }
  }

  async function handleConfirmTransition() {
    if (submitting || !effectiveSelectedStatus) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          toStatus: effectiveSelectedStatus,
          note: note.trim() || undefined,
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        setError(json.error?.message ?? "Could not update order status.");
        setConfirmOpen(false);
        if (res.status === 409) {
          await refreshOrderDetail();
        }
        return;
      }

      const updated = json.order as AdminOrderDetailDto;
      setOrder(updated);
      setSelectedStatus(updated.allowedNextStatuses[0] ?? "");
      setNote("");
      setConfirmOpen(false);
      setSuccess(`Order status updated to "${formatStatusLabel(updated.status)}".`);
    } catch {
      setError("Unable to reach the server. Please try again.");
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  const awaitingPaidForConfirmation =
    order.status === "pending_payment" &&
    order.paymentStatus !== "paid" &&
    !order.allowedNextStatuses.includes("confirmed");

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4 border border-ink/20 bg-paper p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-3xl leading-tight tracking-[-.03em] sm:text-4xl">
              {order.orderNumber}
            </h1>
            <Badge tone={orderStatusTone(order.status)}>{formatStatusLabel(order.status)}</Badge>
            <Badge tone={paymentStatusTone(order.paymentStatus)}>
              Payment: {formatStatusLabel(order.paymentStatus)}
            </Badge>
            <Badge tone={order.customerType === "registered" ? "stone" : "neutral"}>{order.customerType}</Badge>
          </div>
          <p className="text-sm text-ink/75">
            Placed {formatOrderDateTime(order.createdAt)} · Last updated {formatOrderDateTime(order.updatedAt)}
          </p>
        </div>

        <LinkButton href={backHref} variant="outline" className="min-h-11 px-4 py-2 text-xs">
          <Icon name="back" className="size-4" />
          Back to orders
        </LinkButton>
      </div>

      {error && (
        <div role="alert" className="border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      {success && (
        <div role="status" className="border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
          {success}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        {/* Left Column: Items, Totals, Timeline, History */}
        <div className="space-y-8">
          {/* Order Items */}
          <section aria-labelledby="order-items-heading" className="border border-ink/20 bg-paper">
            <div className="border-b border-ink/15 px-5 py-4">
              <h2 id="order-items-heading" className="font-display text-2xl">
                Order Items
              </h2>
            </div>

            {order.items.length === 0 ? (
              <StatePanel icon="package" title="No items recorded" className="py-8" />
            ) : (
              <>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-ink/15 text-xs font-semibold uppercase tracking-widest text-ink/75">
                        <th className="px-5 py-3">Product</th>
                        <th className="px-5 py-3">SKU</th>
                        <th className="px-5 py-3 text-right">Unit price</th>
                        <th className="px-5 py-3 text-right">Qty</th>
                        <th className="px-5 py-3 text-right">Line total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/10">
                      {order.items.map((item, idx) => (
                        <tr key={`${item.sku}-${idx}`}>
                          <td className="px-5 py-3">
                            <p className="font-semibold">{item.productName}</p>
                            <p className="text-xs text-ink/70">{item.variantLabel}</p>
                          </td>
                          <td className="px-5 py-3 text-xs text-ink/80">{item.sku}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{formatMoney(item.unitPricePaise)}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{item.quantity}</td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums">
                            {formatMoney(item.lineTotalPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-ink/10 sm:hidden">
                  {order.items.map((item, idx) => (
                    <li key={`${item.sku}-${idx}`} className="p-4 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{item.productName}</p>
                          <p className="text-xs text-ink/70">
                            {item.variantLabel} · {item.sku}
                          </p>
                        </div>
                        <p className="font-semibold tabular-nums">{formatMoney(item.lineTotalPaise)}</p>
                      </div>
                      <p className="mt-1 text-xs text-ink/75 tabular-nums">
                        {item.quantity} × {formatMoney(item.unitPricePaise)}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {/* Totals Breakdown */}
            <dl className="space-y-2 border-t border-ink/15 px-5 py-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink/75">Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(order.subtotalPaise)}</dd>
              </div>
              {order.discountPaise > 0 && (
                <div className="flex justify-between text-success">
                  <dt>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</dt>
                  <dd className="tabular-nums">-{formatMoney(order.discountPaise)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink/75">Shipping</dt>
                <dd className="tabular-nums">{formatMoney(order.shippingPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink/75">Tax</dt>
                <dd className="tabular-nums">{formatMoney(order.taxPaise)}</dd>
              </div>
              <div className="flex justify-between border-t border-ink/15 pt-2 text-base font-semibold">
                <dt>Total ({order.currency})</dt>
                <dd className="tabular-nums">{formatMoney(order.totalPaise)}</dd>
              </div>
            </dl>
          </section>

          {/* Status Timeline & History */}
          <section aria-labelledby="order-history-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-history-heading" className="font-display text-2xl">
              Fulfillment &amp; Status History
            </h2>

            {order.status === "cancelled" ? (
              <div className="mt-4 border border-error/30 bg-error/10 px-4 py-3 text-sm text-error">
                This order is cancelled.
              </div>
            ) : (
              <div className="mt-5">
                <OrderTimeline current={statusToTimelineIndex(order.status)} />
              </div>
            )}

            <div className="mt-6 border-t border-ink/15 pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-widest text-ink/75">Audit Trail</h3>
              {order.statusHistory.length === 0 ? (
                <p className="mt-3 text-sm text-ink/70">No status transitions recorded.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {order.statusHistory.map((entry) => (
                    <li key={entry.id} className="border border-ink/15 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          {entry.fromStatus ? `${formatStatusLabel(entry.fromStatus)} → ` : ""}
                          {formatStatusLabel(entry.toStatus)}
                        </span>
                        <span className="text-xs text-ink/70">{formatOrderDateTime(entry.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-xs text-ink/75">
                        Actor: {entry.actorType}
                        {entry.actorAdminName ? ` (${entry.actorAdminName})` : entry.actorId ? ` (${entry.actorId})` : ""}
                      </p>
                      {entry.note && <p className="mt-2 border-l-2 border-olive/50 pl-2.5 text-sm">{entry.note}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Transition Controls, Customer, Shipping, Payment, Reservations */}
        <div className="space-y-6">
          {/* Status Transition Panel */}
          {canWrite && (
            <section aria-labelledby="order-transition-heading" className="border border-ink/20 bg-paper p-5">
              <h2 id="order-transition-heading" className="font-display text-2xl">
                Update Status
              </h2>

              {awaitingPaidForConfirmation && (
                <p className="mt-3 border border-gold/40 bg-gold/10 px-3 py-2.5 text-xs leading-5 text-ink">
                  Confirmation is unavailable because payment status is{" "}
                  <span className="font-semibold">{formatStatusLabel(order.paymentStatus)}</span> (must be paid).
                </p>
              )}

              {order.allowedNextStatuses.length === 0 ? (
                <p className="mt-3 text-sm text-ink/75">No further status transitions are available for this order.</p>
              ) : (
                <div className="mt-4 space-y-4">
                  <SelectField
                    id="order-next-status"
                    label="Next status"
                    required
                    value={effectiveSelectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    disabled={submitting}
                  >
                    {order.allowedNextStatuses.map((status) => (
                      <option key={status} value={status}>
                        {formatStatusLabel(status)}
                      </option>
                    ))}
                  </SelectField>

                  <div>
                    <TextAreaField
                      id="order-transition-note"
                      label="Transition note"
                      maxLength={255}
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Optional internal note attached to this status change"
                      disabled={submitting}
                    />
                    <p className="mt-1 text-right text-xs text-ink/60 tabular-nums">{note.length} / 255</p>
                  </div>

                  <Button
                    className="w-full"
                    onClick={() => setConfirmOpen(true)}
                    disabled={submitting || !effectiveSelectedStatus}
                  >
                    {submitting ? "Updating…" : "Update status"}
                  </Button>
                </div>
              )}
            </section>
          )}

          {/* Customer & Shipping Address */}
          <section aria-labelledby="order-customer-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-customer-heading" className="font-display text-2xl">
              Customer &amp; Delivery
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-widest text-ink/65">Customer</dt>
                <dd className="mt-0.5 font-medium">
                  {order.customerName} ({order.customerType})
                </dd>
                <dd className="text-ink/80">{order.customerEmail}</dd>
              </div>

              {order.shippingAddress && (
                <div className="border-t border-ink/10 pt-3">
                  <dt className="text-xs font-semibold uppercase tracking-widest text-ink/65">Shipping address</dt>
                  <dd className="mt-1 font-medium">{order.shippingAddress.fullName}</dd>
                  <dd>{order.shippingAddress.phone}</dd>
                  <dd className="mt-1 text-ink/85">
                    {order.shippingAddress.line1}
                    {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}
                  </dd>
                  <dd className="text-ink/85">
                    {order.shippingAddress.city}, {order.shippingAddress.district}
                  </dd>
                  <dd className="text-ink/85">
                    {order.shippingAddress.stateName} ({order.shippingAddress.stateCode}) —{" "}
                    {order.shippingAddress.pincode}
                  </dd>
                </div>
              )}

              {order.customerNotes && (
                <div className="border-t border-ink/10 pt-3">
                  <dt className="text-xs font-semibold uppercase tracking-widest text-ink/65">Customer notes</dt>
                  <dd className="mt-1 text-ink/85">{order.customerNotes}</dd>
                </div>
              )}
            </dl>
          </section>

          {/* Payment Information */}
          <section aria-labelledby="order-payment-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-payment-heading" className="font-display text-2xl">
              Payment Details
            </h2>
            <p className="mt-2 text-sm">
              Current status:{" "}
              <Badge tone={paymentStatusTone(order.paymentStatus)}>{formatStatusLabel(order.paymentStatus)}</Badge>
            </p>
            {order.payments.length === 0 ? (
              <p className="mt-3 text-xs text-ink/70">No payment gateway records recorded for this order yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {order.payments.map((pay) => (
                  <li key={pay.publicId} className="border border-ink/15 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold">
                      <span className="uppercase">{pay.provider}</span>
                      <span>{formatMoney(pay.amountPaise)}</span>
                    </div>
                    <p className="mt-1 text-ink/75">Status: {formatStatusLabel(pay.status)}</p>
                    {pay.providerOrderId && <p className="text-ink/75">Order ref: {pay.providerOrderId}</p>}
                    {pay.providerPaymentId && <p className="text-ink/75">Payment ref: {pay.providerPaymentId}</p>}
                    {pay.failureReason && <p className="mt-1 text-error">Reason: {pay.failureReason}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Inventory Reservations */}
          <section aria-labelledby="order-reservations-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-reservations-heading" className="font-display text-2xl">
              Inventory Reservations
            </h2>
            {order.reservationExpiresAt && (
              <p className="mt-1 text-xs text-ink/75">
                Reservation expiry: {formatOrderDateTime(order.reservationExpiresAt)}
              </p>
            )}
            {order.reservations.length === 0 ? (
              <p className="mt-3 text-xs text-ink/70">No inventory reservation rows recorded.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {order.reservations.map((res) => (
                  <li key={res.publicId} className="border border-ink/15 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span>{res.sku ?? res.variantPublicId ?? "Variant"}</span>
                      <Badge tone={res.status === "committed" ? "success" : res.status === "active" ? "gold" : "neutral"}>
                        {res.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-ink/75">
                      Qty: {res.quantity}
                      {res.variantLabel ? ` · ${res.variantLabel}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        onConfirm={() => void handleConfirmTransition()}
        title={`Change status to "${formatStatusLabel(effectiveSelectedStatus)}"?`}
        description={
          effectiveSelectedStatus === "confirmed"
            ? "Confirming this paid order will atomically commit its reserved inventory."
            : effectiveSelectedStatus === "cancelled" && order.status === "pending_payment"
              ? "Cancelling this pending order will release its active inventory reservations."
              : effectiveSelectedStatus === "cancelled"
                ? "Cancelling after confirmation will not automatically restock committed inventory."
                : `Update order ${order.orderNumber} from "${formatStatusLabel(order.status)}" to "${formatStatusLabel(effectiveSelectedStatus)}".`
        }
        confirmLabel={submitting ? "Updating…" : "Confirm update"}
        busy={submitting}
      />
    </div>
  );
}
