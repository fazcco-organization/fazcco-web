import type { Metadata } from "next";
import Link from "next/link";
import Badge from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import AccountShell from "@/features/customers/account-shell";
import ProfileForm from "@/features/customers/profile-form";
import { listCustomerAddresses } from "@/features/customers/service";
import { formatOrderDate, formatStatusLabel, orderStatusTone } from "@/features/orders/components/order-badges";
import { listCustomerOrders } from "@/features/orders/service";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const customer = await getOptionalCustomer();
  if (!customer) {
    return <AccountShell active="/account" title="Welcome" />;
  }

  const [orders, addresses] = await Promise.all([
    listCustomerOrders(customer.id),
    listCustomerAddresses(customer.id),
  ]);

  const latestOrder = orders[0] ?? null;
  const defaultAddress = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;

  return (
    <AccountShell active="/account" title={`Welcome, ${customer.name}`} customer={customer}>
      <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
        <section className="border border-ink/20 bg-white/50 p-5 sm:p-7">
          <h2 className="font-display text-2xl">Personal information</h2>
          <p className="mt-1 text-sm text-ink/75">Keep your name and mobile number up to date for deliveries.</p>
          <div className="mt-6">
            <ProfileForm initialName={customer.name} initialPhone={customer.phone} email={customer.email} />
          </div>
        </section>

        <div className="grid gap-6 self-start">
          <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl">Recent orders</h2>
              <Link href="/account/orders" className="text-sm font-semibold underline">
                View all ({orders.length})
              </Link>
            </div>
            {latestOrder ? (
              <div className="mt-4 space-y-2 border-t border-ink/15 pt-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/account/orders/${encodeURIComponent(latestOrder.orderNumber)}`} className="font-semibold underline">
                    {latestOrder.orderNumber}
                  </Link>
                  <Badge tone={orderStatusTone(latestOrder.status)}>{formatStatusLabel(latestOrder.status)}</Badge>
                </div>
                <p className="text-ink/75">
                  Placed {formatOrderDate(latestOrder.createdAt)} · {formatMoney(latestOrder.totalPaise)}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-ink/75">You have not placed any orders with this account yet.</p>
                <LinkButton href="/products" variant="outline">
                  Browse products
                </LinkButton>
              </div>
            )}
          </section>

          <section className="border border-ink/20 bg-white/50 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl">Default address</h2>
              <Link href="/account/addresses" className="text-sm font-semibold underline">
                Manage ({addresses.length})
              </Link>
            </div>
            {defaultAddress ? (
              <div className="mt-4 border-t border-ink/15 pt-4 text-sm leading-6">
                <p className="font-semibold">{defaultAddress.label || defaultAddress.fullName}</p>
                <p className="text-ink/80">
                  {defaultAddress.line1}
                  {defaultAddress.line2 ? `, ${defaultAddress.line2}` : ""}, {defaultAddress.city} – {defaultAddress.pincode}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-ink/75">No saved shipping addresses yet.</p>
                <LinkButton href="/account/addresses" variant="outline">
                  Add an address
                </LinkButton>
              </div>
            )}
          </section>
        </div>
      </div>
    </AccountShell>
  );
}
