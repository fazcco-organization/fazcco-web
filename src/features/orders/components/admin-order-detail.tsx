"use client";

import { useState } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";
import { ConfirmDialog } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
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

export function getOrderStatusTransitionDescription(
  order: Pick<AdminOrderDetailDto, "orderNumber" | "status" | "paymentStatus" | "payments">,
  targetStatus: string,
): string {
  if (targetStatus === "confirmed") {
    return "Confirming this paid order will atomically commit its reserved inventory.";
  }
  if (targetStatus === "cancelled" && order.status === "pending_payment") {
    return "Cancelling this pending order will release its active inventory reservations.";
  }
  const isConfirmedCodCancellation =
    targetStatus === "cancelled" &&
    order.status !== "pending_payment" &&
    order.paymentStatus === "pending" &&
    order.payments.some((p) => p.provider === "cod");
  if (isConfirmedCodCancellation) {
    return "Cancelling this confirmed COD order will automatically restore its committed inventory to stock.";
  }
  if (targetStatus === "cancelled") {
    return "Cancelling after confirmation will not automatically restock committed inventory.";
  }
  return `Update order ${order.orderNumber} from "${formatStatusLabel(order.status)}" to "${formatStatusLabel(targetStatus as OrderStatus)}".`;
}

export default function AdminOrderDetail({
  initialOrder,
  canWrite,
  canRefund = false,
  backHref = "/admin/orders",
}: {
  initialOrder: AdminOrderDetailDto;
  canWrite: boolean;
  canRefund?: boolean;
  backHref?: string;
}) {
  const [order, setOrder] = useState<AdminOrderDetailDto>(initialOrder);
  const [selectedStatus, setSelectedStatus] = useState<string>(initialOrder.allowedNextStatuses[0] ?? "");
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [courierName, setCourierName] = useState(initialOrder.courierName ?? "");
  const [trackingId, setTrackingId] = useState(initialOrder.trackingId ?? "");
  const [trackingUrl, setTrackingUrl] = useState(initialOrder.trackingUrl ?? "");
  const [estimatedDeliveryDate, setEstimatedDeliveryDate] = useState(initialOrder.estimatedDeliveryDate ?? "");
  const [trackingSaving, setTrackingSaving] = useState(false);
  const [recoveryNote, setRecoveryNote] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [recoveryAction, setRecoveryAction] = useState<"recover" | "refund" | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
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
        setCourierName(json.order.courierName ?? "");
        setTrackingId(json.order.trackingId ?? "");
        setTrackingUrl(json.order.trackingUrl ?? "");
        setEstimatedDeliveryDate(json.order.estimatedDeliveryDate ?? "");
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

  async function handleSaveTracking(e: React.FormEvent) {
    e.preventDefault();
    if (trackingSaving || !canWrite) return;
    setTrackingSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/tracking`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courierName: courierName.trim(),
          trackingId: trackingId.trim(),
          trackingUrl: trackingUrl.trim() || null,
          estimatedDeliveryDate: estimatedDeliveryDate.trim() || null,
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        setError(json.error?.message ?? "Could not save shipping & tracking details.");
        return;
      }

      const updated = json.order as AdminOrderDetailDto;
      setOrder(updated);
      setCourierName(updated.courierName ?? "");
      setTrackingId(updated.trackingId ?? "");
      setTrackingUrl(updated.trackingUrl ?? "");
      setEstimatedDeliveryDate(updated.estimatedDeliveryDate ?? "");
      setSuccess("Shipping & tracking details saved.");
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setTrackingSaving(false);
    }
  }

  const missingShippedTracking =
    effectiveSelectedStatus === "shipped" && (!order.courierName?.trim() || !order.trackingId?.trim());

  const awaitingPaidForConfirmation =
    order.status === "pending_payment" &&
    order.paymentStatus !== "paid" &&
    !order.allowedNextStatuses.includes("confirmed");

  const refunds = order.refunds ?? [];
  const paymentEvents = order.paymentEvents ?? [];
  const investigationLogs = order.investigationLogs ?? [];
  const itemAvailability = order.itemAvailability ?? {};
  const hasBlockingRefund = refunds.some((r) => r.status === "pending" || r.status === "uncertain" || r.status === "processed");
  const canFulfillReviewOrder = canWrite && order.status === "payment_review" && order.paymentStatus === "paid" && !hasBlockingRefund;
  const canIssueRefund =
    canRefund &&
    order.paymentStatus === "paid" &&
    ["payment_review", "confirmed", "processing", "cancelled"].includes(order.status) &&
    !refunds.some((r) => r.status === "processed");
  const canReconcile =
    canWrite &&
    (order.status === "payment_review" ||
      order.paymentStatus === "authorized" ||
      refunds.some((r) => r.status === "pending" || r.status === "uncertain"));
  const canConfirmCodCash =
    canWrite &&
    order.paymentStatus === "pending" &&
    !["cancelled", "refunded", "pending_payment"].includes(order.status) &&
    order.payments.some((p) => p.provider === "cod");

  async function handleRecoverFulfill() {
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/recover`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note: recoveryNote.trim() || undefined }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not recover order for fulfillment.");
        setRecoveryAction(null);
        return;
      }
      setOrder(json.order as AdminOrderDetailDto);
      setRecoveryNote("");
      setRecoveryAction(null);
      setSuccess("Late-paid order confirmed and inventory committed.");
    } catch {
      setError("Unable to reach the server. Please try again.");
      setRecoveryAction(null);
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleIssueRefund() {
    if (recoveryBusy || refundReason.trim().length < 3) return;
    setRecoveryBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/refund`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: refundReason.trim(), expectedStatus: order.status }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not initiate refund.");
        setRecoveryAction(null);
        await refreshOrderDetail();
        return;
      }
      setOrder(json.order as AdminOrderDetailDto);
      setRefundReason("");
      setRecoveryAction(null);
      if (json.refundStatus === "processed") {
        setSuccess("Full refund processed with Razorpay.");
      } else if (json.refundStatus === "uncertain") {
        setSuccess("Refund outcome is uncertain; please reconcile with Razorpay before retrying.");
      } else {
        setSuccess("Refund initiated and awaiting Razorpay confirmation.");
      }
    } catch {
      setError("Unable to reach the server. Please try again.");
      setRecoveryAction(null);
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleReconcile() {
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/reconcile`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not reconcile payment state.");
        return;
      }
      setOrder(json.order as AdminOrderDetailDto);
      setSuccess("Payment and refund state reconciled with Razorpay.");
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleConfirmCodCashCollected() {
    if (recoveryBusy || !canConfirmCodCash) return;
    setRecoveryBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/cod-collected`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not confirm COD cash collection.");
        return;
      }
      setOrder(json.order as AdminOrderDetailDto);
      setSuccess("COD cash collection confirmed and marked paid.");
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setRecoveryBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4 border border-ink/20 bg-paper p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className={adminType.pageTitle}>
              {order.orderNumber}
            </h1>
            <Badge tone={orderStatusTone(order.status)} uppercase={false}>{formatStatusLabel(order.status)}</Badge>
            <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
              Payment: {formatStatusLabel(order.paymentStatus)}
            </Badge>
            <Badge tone={order.customerType === "registered" ? "stone" : "neutral"} uppercase={false}>
              {formatStatusLabel(order.customerType)}
            </Badge>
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
              <h2 id="order-items-heading" className={adminType.sectionHeading}>
                Order Items
              </h2>
            </div>

            {order.items.length === 0 ? (
              <StatePanel icon="package" typography="sans" title="No items recorded" className="py-8" />
            ) : (
              <>
                <div className="hidden overflow-x-auto sm:block">
                  <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
                    <thead>
                      <tr className={adminType.tableHeadRow}>
                        <th className="whitespace-nowrap px-5 py-3">Product</th>
                        <th className="whitespace-nowrap px-5 py-3">SKU</th>
                        <th className="whitespace-nowrap px-5 py-3 text-right">Unit price</th>
                        <th className="whitespace-nowrap px-5 py-3 text-right">Qty</th>
                        <th className="whitespace-nowrap px-5 py-3 text-right">Line total</th>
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
            <h2 id="order-history-heading" className={adminType.sectionHeading}>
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
              <h3 className={adminType.subHeading}>Audit Trail</h3>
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
              <h2 id="order-transition-heading" className={adminType.sectionHeading}>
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

                  {missingShippedTracking && (
                    <p className="border border-gold/40 bg-linen p-3 text-xs text-ink">
                      Save courier name and tracking ID in Shipping &amp; Tracking Information before marking this order
                      as shipped.
                    </p>
                  )}

                  <Button
                    className="w-full"
                    onClick={() => setConfirmOpen(true)}
                    disabled={submitting || !effectiveSelectedStatus || missingShippedTracking}
                  >
                    {submitting ? "Updating…" : "Update status"}
                  </Button>
                </div>
              )}
            </section>
          )}

          {/* Shipping & Tracking Information */}
          <section aria-labelledby="order-tracking-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-tracking-heading" className={adminType.sectionHeading}>
              Shipping &amp; Tracking Information
            </h2>
            {canWrite ? (
              <form className="mt-4 space-y-3" onSubmit={(e) => void handleSaveTracking(e)}>
                <TextField
                  id="order-courier-name"
                  label="Courier name"
                  required
                  maxLength={120}
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="e.g. Blue Dart, Delhivery"
                  disabled={trackingSaving}
                />
                <TextField
                  id="order-tracking-id"
                  label="Tracking ID"
                  required
                  maxLength={120}
                  value={trackingId}
                  onChange={(e) => setTrackingId(e.target.value)}
                  placeholder="e.g. BD123456789IN"
                  disabled={trackingSaving}
                />
                <TextField
                  id="order-tracking-url"
                  label="Courier tracking URL (optional)"
                  type="url"
                  maxLength={500}
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                  placeholder="https://..."
                  disabled={trackingSaving}
                />
                <TextField
                  id="order-estimated-delivery"
                  label="Estimated delivery date (optional)"
                  type="date"
                  value={estimatedDeliveryDate}
                  onChange={(e) => setEstimatedDeliveryDate(e.target.value)}
                  disabled={trackingSaving}
                />
                <Button type="submit" className="w-full" disabled={trackingSaving}>
                  {trackingSaving ? "Saving…" : "Save tracking details"}
                </Button>
              </form>
            ) : (
              <dl className="mt-4 space-y-2 text-sm">
                <div>
                  <dt className={adminType.fieldLabelMeta}>Courier</dt>
                  <dd className="mt-0.5">{order.courierName ?? "Not assigned"}</dd>
                </div>
                <div>
                  <dt className={adminType.fieldLabelMeta}>Tracking ID</dt>
                  <dd className="mt-0.5 font-mono text-xs">{order.trackingId ?? "Not assigned"}</dd>
                </div>
                {order.trackingUrl && (
                  <div>
                    <dt className={adminType.fieldLabelMeta}>Tracking URL</dt>
                    <dd className="mt-0.5 break-all">
                      <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer" className="underline">
                        {order.trackingUrl}
                      </a>
                    </dd>
                  </div>
                )}
                {order.estimatedDeliveryDate && (
                  <div>
                    <dt className={adminType.fieldLabelMeta}>Estimated delivery</dt>
                    <dd className="mt-0.5">{order.estimatedDeliveryDate}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>

          {/* Customer & Shipping Address */}
          <section aria-labelledby="order-customer-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-customer-heading" className={adminType.sectionHeading}>
              Customer &amp; Delivery
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div>
                <dt className={adminType.fieldLabelMeta}>Customer</dt>
                <dd className="mt-0.5 font-medium">
                  {order.customerName} ({order.customerType})
                </dd>
                <dd className="text-ink/80">{order.customerEmail}</dd>
              </div>

              {order.shippingAddress && (
                <div className="border-t border-ink/10 pt-3">
                  <dt className={adminType.fieldLabelMeta}>Shipping address</dt>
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
                  <dt className={adminType.fieldLabelMeta}>Customer notes</dt>
                  <dd className="mt-1 text-ink/85">{order.customerNotes}</dd>
                </div>
              )}
            </dl>
          </section>

          {/* Payment Information */}
          <section aria-labelledby="order-payment-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-payment-heading" className={adminType.sectionHeading}>
              Payment Details
            </h2>
            <p className="mt-2 text-sm">
              Current status:{" "}
              <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                {formatStatusLabel(order.paymentStatus)}
              </Badge>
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

            {(order.status === "payment_review" || refunds.length > 0 || canIssueRefund || canReconcile || canConfirmCodCash) && (
              <div className="mt-4 space-y-3 border-t border-ink/15 pt-4">
                <h3 className={adminType.subHeading}>
                  Payment Recovery &amp; Refunds
                </h3>

                {order.status === "payment_review" && (
                  <div className="border border-ink/15 bg-sand/30 p-3 text-xs">
                    <p className="font-semibold">Late Payment Review</p>
                    <p className="mt-1 text-ink/80">
                      Payment was captured after reservation expiry. Verify live stock below before fulfilling or
                      issuing a full refund.
                    </p>
                    <ul className="mt-2 space-y-1">
                      {order.items.map((item) => {
                        const avail = itemAvailability[item.sku];
                        return (
                          <li key={item.sku} className="flex justify-between gap-2">
                            <span>
                              {item.sku} (need {item.quantity})
                            </span>
                            <span className="tabular-nums">
                              {avail ? `avail ${avail.available} / on-hand ${avail.onHand}` : "unknown"}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {refunds.length > 0 && (
                  <ul className="space-y-2">
                    {refunds.map((ref) => (
                      <li key={ref.publicId} className="border border-ink/15 p-2.5 text-xs">
                        <div className="flex items-center justify-between font-semibold">
                          <span>Full Refund ({formatMoney(ref.amountPaise)})</span>
                          <Badge
                            uppercase={false}
                            tone={
                              ref.status === "processed"
                                ? "success"
                                : ref.status === "failed"
                                  ? "error"
                                  : "gold"
                            }
                          >
                            {formatStatusLabel(ref.status)}
                          </Badge>
                        </div>
                        {ref.providerRefundId && <p className="mt-1 text-ink/75">Refund ref: {ref.providerRefundId}</p>}
                        {ref.reason && <p className="mt-0.5 text-ink/75">Reason: {ref.reason}</p>}
                        {ref.failureReason && <p className="mt-0.5 text-error">{ref.failureReason}</p>}
                      </li>
                    ))}
                  </ul>
                )}

                {canFulfillReviewOrder && (
                  <div className="space-y-2">
                    <TextAreaField
                      id="order-recover-note"
                      label="Fulfillment note"
                      maxLength={255}
                      rows={2}
                      value={recoveryNote}
                      onChange={(e) => setRecoveryNote(e.target.value)}
                      placeholder="Optional note for late-payment fulfillment"
                      disabled={recoveryBusy}
                    />
                    <Button
                      className="w-full"
                      onClick={() => setRecoveryAction("recover")}
                      disabled={recoveryBusy}
                    >
                      Fulfill with available stock
                    </Button>
                  </div>
                )}

                {canIssueRefund && (
                  <div className="space-y-2">
                    <TextAreaField
                      id="order-refund-reason"
                      label="Full refund reason"
                      maxLength={255}
                      rows={2}
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder="Required reason for full Razorpay refund"
                      disabled={recoveryBusy}
                    />
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => setRecoveryAction("refund")}
                      disabled={recoveryBusy || refundReason.trim().length < 3}
                    >
                      Issue full refund ({formatMoney(order.totalPaise)})
                    </Button>
                  </div>
                )}

                {canReconcile && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleReconcile()}
                    disabled={recoveryBusy}
                  >
                    {recoveryBusy ? "Reconciling…" : "Reconcile with Razorpay"}
                  </Button>
                )}

                {canConfirmCodCash && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleConfirmCodCashCollected()}
                    disabled={recoveryBusy}
                  >
                    {recoveryBusy ? "Confirming…" : "Confirm COD Cash Collected"}
                  </Button>
                )}
              </div>
            )}

            {(paymentEvents.length > 0 || investigationLogs.length > 0) && (
              <div className="mt-4 space-y-2 border-t border-ink/15 pt-4 text-xs">
                <h3 className={adminType.subHeading}>
                  Gateway Events &amp; Investigation
                </h3>
                {paymentEvents.map((ev) => (
                  <div key={ev.providerEventId} className="border border-ink/10 p-2">
                    <div className="flex justify-between font-medium">
                      <span>{ev.eventType}</span>
                      <span>
                        {ev.status} ({ev.attempts}x)
                      </span>
                    </div>
                    {ev.lastError && <p className="mt-0.5 text-error">{ev.lastError}</p>}
                  </div>
                ))}
                {investigationLogs.map((log, i) => (
                  <div key={`${log.action}-${i}`} className="border border-ink/10 bg-sand/20 p-2">
                    <p className="font-medium">{log.action}</p>
                    {log.metadata && (
                      <p className="mt-0.5 break-all text-ink/75">{JSON.stringify(log.metadata)}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Inventory Reservations */}
          <section aria-labelledby="order-reservations-heading" className="border border-ink/20 bg-paper p-5">
            <h2 id="order-reservations-heading" className={adminType.sectionHeading}>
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
                      <Badge
                        uppercase={false}
                        tone={res.status === "committed" ? "success" : res.status === "active" ? "gold" : "neutral"}
                      >
                        {formatStatusLabel(res.status)}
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
        description={getOrderStatusTransitionDescription(order, effectiveSelectedStatus)}
        confirmLabel={submitting ? "Updating…" : "Confirm update"}
        busy={submitting}
        typography="sans"
      />

      <ConfirmDialog
        open={recoveryAction !== null}
        onClose={() => {
          if (!recoveryBusy) setRecoveryAction(null);
        }}
        onConfirm={() => {
          if (recoveryAction === "recover") void handleRecoverFulfill();
          if (recoveryAction === "refund") void handleIssueRefund();
        }}
        title={
          recoveryAction === "refund"
            ? `Issue full refund of ${formatMoney(order.totalPaise)}?`
            : `Fulfill late-paid order ${order.orderNumber}?`
        }
        description={
          recoveryAction === "refund"
            ? `This will initiate a full Razorpay refund for ${order.orderNumber}. Reason: "${refundReason.trim()}".`
            : `This will atomically decrement on-hand inventory and confirm ${order.orderNumber}.`
        }
        confirmLabel={recoveryBusy ? "Processing…" : recoveryAction === "refund" ? "Confirm refund" : "Confirm fulfillment"}
        busy={recoveryBusy}
        typography="sans"
      />
    </div>
  );
}
