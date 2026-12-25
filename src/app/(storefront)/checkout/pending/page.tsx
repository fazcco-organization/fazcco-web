import type { Metadata } from "next";
import PaymentResult, { safeOrderRef } from "@/features/checkout/payment-result";
import { getCheckoutOrderOutcome } from "@/features/payments/service";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";

export const metadata: Metadata = { title: "Payment pending", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; token?: string }>;
}) {
  const { order, token } = await searchParams;
  const customer = await getCurrentCustomer();
  const orderRef = safeOrderRef(order);
  const outcome = await getCheckoutOrderOutcome({
    orderNumber: orderRef,
    trackingToken: token,
    userId: customer?.id ?? null,
  });

  const kind =
    outcome?.paymentStatus === "paid"
      ? "success"
      : outcome?.paymentStatus === "failed" || outcome?.status === "cancelled"
        ? "failed"
        : "pending";

  return (
    <PaymentResult kind={kind} orderNumber={outcome?.orderNumber ?? orderRef}>
      {kind === "success" ? (
        <p>Your payment is verified and your order is confirmed.</p>
      ) : kind === "failed" ? (
        <p>This payment attempt did not succeed. Please try again from checkout.</p>
      ) : (
        <p>Your order is saved and awaiting payment confirmation. You can check its status anytime on the order tracking page.</p>
      )}
    </PaymentResult>
  );
}
