import type { Metadata } from "next";
import AccountShell from "@/features/customers/account-shell";

export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } };

export default function AccountPage() {
  return <AccountShell active="/account" title="Welcome" />;
}
