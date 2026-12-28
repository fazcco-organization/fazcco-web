import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import OrderTimeline from "@/features/orders/order-timeline";
import TrackOrderForm from "@/features/orders/track-order-form";

export const metadata: Metadata = { title: "Track an order", description: "Follow your FAZCCO order with your order number and email.", alternates: { canonical: "/track-order" } };

export default async function TrackOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { order } = await searchParams;
  const initialOrderNumber = typeof order === "string" ? order.trim().slice(0, 32) : "";

  return (
    <PageFrame eyebrow="Order tracking" title="Track your order" intro={<p>Enter the order number from your confirmation email and the email address you used.</p>}>
      <div className="mt-8 grid items-start gap-10 lg:grid-cols-2 lg:gap-20">
        <TrackOrderForm initialOrderNumber={initialOrderNumber} />
        <div>
          <h2 className="font-display text-2xl">What the stages mean</h2>
          <p className="mb-5 mt-2 text-sm">Your order moves through these steps. We email you at each major update.</p>
          <OrderTimeline />
        </div>
      </div>
    </PageFrame>
  );
}
