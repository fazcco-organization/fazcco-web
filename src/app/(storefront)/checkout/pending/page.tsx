import type { Metadata } from "next";
import PaymentResult, { safeOrderRef } from "@/features/checkout/payment-result";

export const metadata: Metadata = { title: "Payment pending", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <PaymentResult kind="pending" orderNumber={safeOrderRef(order)}>
      <p>Your bank hasn&apos;t confirmed the payment yet. Please don&apos;t pay again. We&apos;ll email you as soon as it&apos;s confirmed, and you can check the status by tracking your order.</p>
    </PaymentResult>
  );
}
