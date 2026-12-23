import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import PendingForm from "@/components/shared/pending-form";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import OrderTimeline from "@/features/orders/order-timeline";

export const metadata: Metadata = { title: "Track an order", description: "Follow your FAZCCO order with your order number and email.", alternates: { canonical: "/track-order" } };

export default function TrackOrderPage() {
  return (
    <PageFrame eyebrow="Order tracking" title="Track your order" intro={<p>Enter the order number from your confirmation email and the email address you used.</p>}>
      <div className="mt-8 grid items-start gap-10 lg:grid-cols-2 lg:gap-20">
        <PendingForm className="grid max-w-md gap-4" notice="Order tracking isn't available yet. Nothing was looked up.">
          <TextField id="orderNumber" label="Order number" required autoComplete="off" autoCapitalize="characters" />
          <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required />
          <Button type="submit">Track order</Button>
        </PendingForm>
        <div>
          <h2 className="font-display text-2xl">What the stages mean</h2>
          <p className="mb-5 mt-2 text-sm">Your order moves through these steps. We email you at each major update.</p>
          <OrderTimeline />
        </div>
      </div>
    </PageFrame>
  );
}
