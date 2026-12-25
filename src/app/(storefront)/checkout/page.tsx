import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import CheckoutForm from "@/features/checkout/checkout-form";
import { isRazorpayConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

export default function CheckoutPage() {
  return (
    <PageFrame eyebrow="Checkout" title="Complete your order">
      <CheckoutForm razorpayConfigured={isRazorpayConfigured()} />
    </PageFrame>
  );
}
