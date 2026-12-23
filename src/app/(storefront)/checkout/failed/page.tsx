import type { Metadata } from "next";
import PaymentResult, { safeOrderRef } from "@/features/checkout/payment-result";

export const metadata: Metadata = { title: "Payment unsuccessful", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <PaymentResult kind="failed" orderNumber={safeOrderRef(order)}>
      <p>No money has been taken for this attempt, or any amount debited will be refunded by your bank. Your items are still in your bag, so you can try again.</p>
    </PaymentResult>
  );
}
