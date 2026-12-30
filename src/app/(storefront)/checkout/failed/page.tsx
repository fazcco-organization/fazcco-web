import type { Metadata } from "next";
import PaymentResult, { safeOrderRef } from "@/features/checkout/payment-result";
import { getCheckoutOrderOutcome } from "@/features/payments/service";
import { getStoreProfile } from "@/features/settings/service";
import { formatPhoneHref } from "@/features/settings/store-profile";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";

export const metadata: Metadata = { title: "Payment unsuccessful", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; token?: string }>;
}) {
  const { order, token } = await searchParams;
  const [customer, profile] = await Promise.all([getCurrentCustomer(), getStoreProfile()]);
  const orderRef = safeOrderRef(order);
  const outcome = await getCheckoutOrderOutcome({
    orderNumber: orderRef,
    trackingToken: token,
    userId: customer?.id ?? null,
  });

  const kind =
    outcome?.paymentStatus === "paid"
      ? "success"
      : outcome && outcome.paymentStatus === "pending" && outcome.status === "pending_payment"
        ? "failed"
        : "failed";

  return (
    <PaymentResult kind={kind} orderNumber={outcome?.orderNumber ?? orderRef}>
      {kind === "success" ? (
        <p>Your payment was actually verified and your order is confirmed.</p>
      ) : (
        <>
          <p>No money has been taken for this attempt, or any amount debited will be refunded by your bank. Your items are still in your bag, so you can try again.</p>
          <p className="mt-2 text-xs text-ink/75">
            Need help? Contact customer care at{" "}
            <a href={`mailto:${profile.supportEmail}`} className="underline">{profile.supportEmail}</a>{" "}
            or{" "}
            <a href={formatPhoneHref(profile.supportPhone)} className="underline">{profile.supportPhone}</a>.
          </p>
        </>
      )}
    </PaymentResult>
  );
}
