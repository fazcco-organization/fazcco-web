import type { Metadata } from "next";
import AccountShell from "@/features/customers/account-shell";

export const metadata: Metadata = { title: "Your orders", robots: { index: false, follow: false } };

export default function AccountOrdersPage() {
  return <AccountShell active="/account/orders" title="Order history" />;
}
