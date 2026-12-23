import type { Metadata } from "next";
import AccountShell from "@/features/customers/account-shell";

export const metadata: Metadata = { title: "Order details", robots: { index: false, follow: false } };

export default function AccountOrderDetailPage() {
  return <AccountShell active="/account/orders" title="Order details" />;
}
