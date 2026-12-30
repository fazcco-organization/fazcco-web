"use client";

import Link from "next/link";
import { useState } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import type { AdminCustomerAddressDto, AdminCustomerDetailDto } from "@/features/customers/admin-service";
import {
  formatOrderDate,
  formatOrderDateTime,
  formatStatusLabel,
  orderStatusTone,
  paymentStatusTone,
} from "@/features/orders/components/order-badges";
import { formatMoney } from "@/lib/money";

function AddressCard({ address, subtitle }: { address: AdminCustomerAddressDto; subtitle?: string }) {
  return (
    <div className="border border-ink/15 bg-linen/40 p-4 text-sm leading-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{address.label || address.fullName}</p>
        {address.isDefault ? <Badge tone="olive" uppercase={false}>Default</Badge> : null}
        {subtitle ? <span className="text-xs text-ink/65">{subtitle}</span> : null}
      </div>
      <p className="text-ink/80">{address.fullName}</p>
      <p className="text-ink/80">
        {address.line1}
        {address.line2 ? `, ${address.line2}` : ""}
      </p>
      <p className="text-ink/80">
        {address.city}, {address.district}, {address.stateName || address.stateCode} – {address.pincode}
      </p>
      <p className="mt-1 text-xs text-ink/70">Phone: {address.phone}</p>
    </div>
  );
}

export default function AdminCustomerDetail({
  initialCustomer,
  canWrite,
}: {
  initialCustomer: AdminCustomerDetailDto;
  canWrite: boolean;
}) {
  const [customer, setCustomer] = useState<AdminCustomerDetailDto>(initialCustomer);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isRegistered = customer.customerType === "registered";
  const nextIsActive = customer.accountStatus !== "active";

  async function handleConfirmStatusChange() {
    if (!isRegistered || !canWrite || submitting) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(`/api/admin/customers/${encodeURIComponent(customer.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          isActive: nextIsActive,
          reason: reason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not update customer status.");
        setConfirmOpen(false);
        return;
      }

      const updated = json.customer as AdminCustomerDetailDto;
      setCustomer(updated);
      setReason("");
      setConfirmOpen(false);
      if (json.changed) {
        setSuccess(
          nextIsActive
            ? "Customer account has been reactivated."
            : `Customer account deactivated${json.revokedSessions ? ` (${json.revokedSessions} active session(s) revoked)` : ""}.`,
        );
      } else {
        setSuccess("Customer account status was already up to date.");
      }
    } catch {
      setError("Unable to reach the server. Please try again.");
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4 border border-ink/20 bg-paper p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={adminType.sectionHeading}>{customer.name}</h2>
            {isRegistered ? <Badge tone="olive" uppercase={false}>Registered</Badge> : <Badge tone="stone" uppercase={false}>Guest</Badge>}
            {customer.accountStatus === "active" && <Badge tone="success" uppercase={false}>Active</Badge>}
            {customer.accountStatus === "inactive" && <Badge tone="error" uppercase={false}>Inactive</Badge>}
            {customer.accountStatus === "not_applicable" && <Badge tone="neutral" uppercase={false}>Not Applicable</Badge>}
            {isRegistered && (
              <Badge tone={customer.emailVerified ? "success" : "gold"}>
                {customer.emailVerified ? "Email verified" : "Email unverified"}
              </Badge>
            )}
          </div>
          <p className="text-sm text-ink/80">
            {customer.email} · {customer.phone || "No phone number"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <LinkButton href="/admin/customers" variant="outline" className="min-h-10 px-4 py-2 text-xs sm:text-sm">
            Back to customers
          </LinkButton>
          {isRegistered && canWrite && (
            <Button
              variant={nextIsActive ? "solid" : "outline"}
              onClick={() => {
                setError(null);
                setSuccess(null);
                setConfirmOpen(true);
              }}
              className="min-h-10 px-4 py-2 text-xs sm:text-sm"
            >
              {nextIsActive ? "Reactivate account" : "Deactivate account"}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-ink/20 bg-paper">
          <StatePanel icon="alert" tone="error" typography="sans" title="Action failed">
            <p>{error}</p>
          </StatePanel>
        </div>
      )}

      {success && (
        <div className="border border-olive/30 bg-olive/10 px-4 py-3 text-sm text-ink">
          {success}
        </div>
      )}

      {/* Statistics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>Total orders</p>
          <p className={`mt-2 ${adminType.metricValue}`}>{customer.totalOrders}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>Paid lifetime spend</p>
          <p className={`mt-2 ${adminType.metricValue}`}>{formatMoney(customer.lifetimeSpentPaise)}</p>
        </div>
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>
            {isRegistered ? "Registered on" : "First order"}
          </p>
          <p className="mt-2 text-lg font-semibold leading-snug text-ink">
            {isRegistered
              ? customer.registeredAt
                ? formatOrderDate(customer.registeredAt)
                : "—"
              : customer.firstOrderAt
                ? formatOrderDate(customer.firstOrderAt)
                : "—"}
          </p>
        </div>
        <div className="border border-ink/20 bg-paper p-5">
          <p className={adminType.metricLabel}>Most recent order</p>
          <p className="mt-2 text-lg font-semibold leading-snug text-ink">
            {customer.lastOrderAt ? formatOrderDate(customer.lastOrderAt) : "No orders yet"}
          </p>
        </div>
      </div>

      {/* Addresses */}
      <div className="grid gap-6 lg:grid-cols-2">
        {isRegistered && (
          <section className="space-y-4 border border-ink/20 bg-paper p-5">
            <h3 className={adminType.cardHeading}>Saved addresses ({customer.savedAddresses.length})</h3>
            {customer.savedAddresses.length === 0 ? (
              <p className="text-sm text-ink/70">No saved addresses on this account.</p>
            ) : (
              <div className="grid gap-3">
                {customer.savedAddresses.map((addr, idx) => (
                  <AddressCard key={addr.publicId ?? idx} address={addr} />
                ))}
              </div>
            )}
          </section>
        )}

        <section className={`space-y-4 border border-ink/20 bg-paper p-5 ${isRegistered ? "" : "lg:col-span-2"}`}>
          <h3 className={adminType.cardHeading}>
            {isRegistered ? "Recent shipping addresses" : "Shipping addresses from orders"} ({customer.recentShippingAddresses.length})
          </h3>
          {customer.recentShippingAddresses.length === 0 ? (
            <p className="text-sm text-ink/70">No shipping addresses recorded from orders yet.</p>
          ) : (
            <div className={`grid gap-3 ${isRegistered ? "" : "sm:grid-cols-2"}`}>
              {customer.recentShippingAddresses.map((addr, idx) => (
                <AddressCard key={idx} address={addr} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Order History */}
      <section className="space-y-4 border border-ink/20 bg-paper p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={adminType.cardHeading}>Order history ({customer.orders.length})</h3>
          {!isRegistered && (
            <p className={adminType.meta}>Guest orders grouped by normalized email; separate from registered accounts.</p>
          )}
        </div>

        {customer.orders.length === 0 ? (
          <p className="text-sm text-ink/70">This customer has not placed any orders yet.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
                <thead>
                  <tr className={adminType.tableHeadRow}>
                    <th className="whitespace-nowrap py-2.5 pr-4">Order</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Placed</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Order status</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Payment</th>
                    <th className="whitespace-nowrap py-2.5 pl-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {customer.orders.map((o) => (
                    <tr key={o.orderNumber} className="hover:bg-linen/40">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/admin/orders/${encodeURIComponent(o.orderNumber)}`}
                          className="font-semibold text-ink underline hover:text-olive"
                        >
                          {o.orderNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-ink/80">{formatOrderDateTime(o.createdAt)}</td>
                      <td className="px-4 py-3">
                        <Badge tone={orderStatusTone(o.status)} uppercase={false}>{formatStatusLabel(o.status)}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={paymentStatusTone(o.paymentStatus)} uppercase={false}>{formatStatusLabel(o.paymentStatus)}</Badge>
                      </td>
                      <td className="py-3 pl-4 text-right font-semibold tabular-nums">{formatMoney(o.totalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 sm:hidden">
              {customer.orders.map((o) => (
                <div key={o.orderNumber} className="space-y-2 border border-ink/15 bg-linen/40 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/admin/orders/${encodeURIComponent(o.orderNumber)}`}
                      className="font-semibold underline"
                    >
                      {o.orderNumber}
                    </Link>
                    <span className="font-semibold tabular-nums">{formatMoney(o.totalPaise)}</span>
                  </div>
                  <p className={adminType.meta}>{formatOrderDateTime(o.createdAt)}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone={orderStatusTone(o.status)} uppercase={false}>{formatStatusLabel(o.status)}</Badge>
                    <Badge tone={paymentStatusTone(o.paymentStatus)} uppercase={false}>{formatStatusLabel(o.paymentStatus)}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Confirmation Modal for Deactivate / Reactivate */}
      <Modal
        open={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        title={nextIsActive ? "Reactivate customer account?" : "Deactivate customer account?"}
        maxWidthClass="max-w-md"
        typography="sans"
      >
        <p className="text-sm leading-6">
          {nextIsActive
            ? `This will allow ${customer.name} (${customer.email}) to sign in again.`
            : `This will immediately sign out ${customer.name} (${customer.email}) from all devices and prevent sign-in. Historical orders will remain intact.`}
        </p>
        <div className="mt-4">
          <TextAreaField
            id="customer-status-reason"
            label="Reason (optional, recorded in audit log)"
            name="reason"
            rows={2}
            maxLength={255}
            placeholder="Optional note for audit trail…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={handleConfirmStatusChange} disabled={submitting}>
            {submitting ? "Updating…" : nextIsActive ? "Reactivate account" : "Deactivate account"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
