import type { Metadata } from "next";
import AccountShell from "@/features/customers/account-shell";

export const metadata: Metadata = { title: "Your addresses", robots: { index: false, follow: false } };

export default function AccountAddressesPage() {
  return <AccountShell active="/account/addresses" title="Saved addresses" />;
}
