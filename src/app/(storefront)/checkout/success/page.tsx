import type { Metadata } from "next";
import PaymentResult, { safeOrderRef } from "@/features/checkout/payment-result";
import { getCheckoutOrderOutcome } from "@/features/payments/service";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";

export const metadata: Metadata = { title: "Order confirmation", robots: { index: false, follow: false } };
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

  if (!outcome) {
    return (
      <PaymentResult kind="pending" orderNumber={orderRef}>
        <p>We couldn&apos;t verify this order&apos;s payment status from your link. Please check your order status using your order number and email.</p>
      </PaymentResult>
    );
  }

  const isCodConfirmed =
    outcome.paymentMethod === "cod" && outcome.status !== "cancelled" && outcome.status !== "refunded";

  const kind =
    outcome.paymentStatus === "paid" || isCodConfirmed
      ? "success"
      : outcome.paymentStatus === "failed" || outcome.status === "cancelled"
        ? "failed"
        : "pending";

  return (
    <PaymentResult kind={kind} orderNumber={outcome.orderNumber}>
      {kind === "success" ? (
        isCodConfirmed ? (
          <p>
            <strong>Cash on Delivery</strong> — Payment due on delivery. Your order is confirmed and you&apos;ll
            receive updates as it is packed and shipped.
          </p>
        ) : (
          <p>Your payment is verified and your order is confirmed. You&apos;ll receive updates as your order is packed and shipped.</p>
        )
      ) : kind === "failed" ? (
        <p>Your payment did not complete. No money has been captured for this attempt.</p>
      ) : (
        <p>Your order has been created and is currently awaiting payment confirmation.</p>
      )}
    </PaymentResult>
  );
}
