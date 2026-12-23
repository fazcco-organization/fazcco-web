import type { Metadata } from "next";
import PaymentResult, { safeOrderRef } from "@/features/checkout/payment-result";

export const metadata: Metadata = { title: "Order confirmation", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <PaymentResult kind="success" orderNumber={safeOrderRef(order)}>
      <p>A confirmation is emailed to you once your payment is verified. You&apos;ll get updates as your order is packed and shipped.</p>
    </PaymentResult>
  );
}
