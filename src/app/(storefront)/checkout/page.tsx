import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import { StatePanel } from "@/components/shared/states";
import { LinkButton } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import { resolveBuyNowItem, type BuyNowSearchParams } from "@/features/checkout/buy-now";
import CheckoutForm from "@/features/checkout/checkout-form";
import { isRazorpayConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<BuyNowSearchParams>;
}) {
  const params = await searchParams;
  const buyNow = await resolveBuyNowItem(params);

  if (buyNow.active && !buyNow.ok) {
    return (
      <PageFrame eyebrow="Checkout" title="Complete your order">
        <div className="mt-8 max-w-xl">
          <StatePanel icon="alert" tone="error" title="Unable to start express checkout">
            <p>{buyNow.error}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {buyNow.productSlug && (
                <LinkButton href={`/products/${encodeURIComponent(buyNow.productSlug)}`} variant="outline">
                  Back to product
                </LinkButton>
              )}
              <LinkButton href="/products">
                Browse skincare <Icon name="arrow" />
              </LinkButton>
            </div>
          </StatePanel>
        </div>
      </PageFrame>
    );
  }

  return (
    <PageFrame eyebrow="Checkout" title="Complete your order">
      <CheckoutForm
        razorpayConfigured={isRazorpayConfigured()}
        buyNowItem={buyNow.active && buyNow.ok ? buyNow.item : null}
      />
    </PageFrame>
  );
}
