import type { Metadata } from "next";
import AccountShell from "@/features/customers/account-shell";
import CustomerOrdersList from "@/features/orders/components/customer-orders-list";
import { listCustomerOrders } from "@/features/orders/service";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";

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
      <CustomerOrdersList orders={orders} />
    </AccountShell>
  );
}
