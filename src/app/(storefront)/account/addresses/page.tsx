import type { Metadata } from "next";
import AccountShell from "@/features/customers/account-shell";
import AddressesManager from "@/features/customers/addresses-manager";
import { listCustomerAddresses } from "@/features/customers/service";
import { getOptionalCustomer } from "@/lib/auth/customer-auth";

export const metadata: Metadata = { title: "Your addresses", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

export default async function AccountAddressesPage() {
  const customer = await getOptionalCustomer();
  if (!customer) {
    return <AccountShell active="/account/addresses" title="Saved addresses" />;
  }

  const addresses = await listCustomerAddresses(customer.id);

  return (
    <AccountShell active="/account/addresses" title="Saved addresses" customer={customer}>
      <AddressesManager initialAddresses={addresses} />
    </AccountShell>
  );
}
