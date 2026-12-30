"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextField, TextAreaField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";
import { getDistrictsForState } from "@/config/india-districts";
import { INDIA_STATES } from "@/config/india-states";
import { useBag, type BagLine } from "@/features/cart/bag-context";
import { BagLines, BagPending, EmptyBag, OrderSummary, type QuoteSummary } from "@/features/cart/bag-parts";

type RazorpaySuccessResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = {
  open: () => void;
  on: (event: string, cb: (res: unknown) => void) => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-ink/20 pt-6">
      <legend className="float-left mb-5 flex w-full items-center gap-3 font-display text-2xl">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-olive text-sm text-white" aria-hidden="true">{n}</span>
        {title}
      </legend>
      <div className="clear-both grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export default function CheckoutForm({
  razorpayConfigured = false,
  buyNowItem = null,
}: {
  razorpayConfigured?: boolean;
  buyNowItem?: BagLine | null;
}) {
  const bag = useBag();
  const router = useRouter();
  const fallbackKey = useId();
  const idempotencyKeyRef = useRef<string>("");
  const isBuyNow = Boolean(buyNowItem);
  const checkoutLines = useMemo(() => (buyNowItem ? [buyNowItem] : bag.lines), [buyNowItem, bag.lines]);
  const ready = isBuyNow || bag.hydrated;

  const [stateCode, setStateCode] = useState("");
  const [district, setDistrict] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"razorpay" | "cod">("razorpay");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteSummary | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `chk-${fallbackKey}-${Date.now()}`;
    }
  }, [fallbackKey]);

  function handlePaymentMethodChange(next: "razorpay" | "cod") {
    setPaymentMethod(next);
    idempotencyKeyRef.current =
      typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `chk-${fallbackKey}-${Date.now()}`;
  }

  useEffect(() => {
    if (!ready || checkoutLines.length === 0 || !stateCode) {
      return;
    }

    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        setQuoteLoading(true);
        setQuoteError(null);
      }
    });

    fetch("/api/checkout/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        items: checkoutLines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        stateCode,
        couponCode: appliedCoupon ?? undefined,
      }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error?.message || "Unable to calculate checkout total.");
        }
        setQuote(data.quote.totals);
        if (appliedCoupon && data.quote.coupon?.code) {
          setCouponMessage(`Coupon ${data.quote.coupon.code} applied.`);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setQuote(null);
        const msg = err instanceof Error ? err.message : "Unable to calculate checkout total.";
        setQuoteError(msg);
        if (appliedCoupon) {
          setAppliedCoupon(null);
          setCouponMessage(msg);
        }
      })
      .finally(() => setQuoteLoading(false));

    return () => controller.abort();
  }, [ready, checkoutLines, stateCode, appliedCoupon]);

  const districtOptions = stateCode ? getDistrictsForState(stateCode) : [];
  const activeQuote = stateCode && checkoutLines.length > 0 ? quote : null;
  const activeQuoteError = stateCode && checkoutLines.length > 0 ? quoteError : null;

  if (!ready) return <BagPending />;
  if (checkoutLines.length === 0) return <EmptyBag />;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitError(null);

    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const phone = String(form.get("phone") ?? "").trim();
    const fullName = String(form.get("fullName") ?? "").trim();
    const line1 = String(form.get("address1") ?? "").trim();
    const line2 = String(form.get("address2") ?? "").trim();
    const city = String(form.get("city") ?? "").trim();
    const pincode = String(form.get("pincode") ?? "").trim();
    const notes = String(form.get("notes") ?? "").trim();

    setSubmitting(true);
    try {
      const orderRes = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          checkoutMode: isBuyNow ? "buy_now" : "bag",
          paymentMethod,
          items: checkoutLines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
          shippingAddress: {
            fullName,
            phone,
            email,
            line1,
            line2: line2 || undefined,
            city,
            district,
            stateCode,
            pincode,
          },
          couponCode: appliedCoupon ?? undefined,
          customerNotes: notes || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });

      const orderData = await orderRes.json();
      if (!orderRes.ok) {
        throw new Error(orderData?.error?.message || "Could not place your order. Please review your details.");
      }

      const orderNumber: string = orderData.order.orderNumber;
      const trackingToken: string | null = orderData.trackingToken ?? null;
      const tokenQuery = trackingToken ? `&token=${encodeURIComponent(trackingToken)}` : "";

      if (paymentMethod === "cod") {
        if (!isBuyNow) bag.clear();
        router.push(`/checkout/success?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
        return;
      }

      if (!razorpayConfigured) {
        if (!isBuyNow) bag.clear();
        router.push(`/checkout/pending?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
        return;
      }

      const rzpOrderRes = await fetch("/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber, trackingToken: trackingToken ?? undefined }),
      });
      const rzpOrderData = await rzpOrderRes.json();
      if (!rzpOrderRes.ok) {
        throw new Error(rzpOrderData?.error?.message || "Could not initialize payment.");
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Unable to load Razorpay Checkout. Please check your connection and try again.");
      }

      const po = rzpOrderData.paymentOrder;
      const rzp = new window.Razorpay({
        key: po.keyId,
        amount: po.amountPaise,
        currency: po.currency,
        name: "FAZCCO",
        description: `Order ${po.orderNumber}`,
        order_id: po.razorpayOrderId,
        prefill: po.prefill,
        theme: { color: "#4f5841" },
        handler: async (response: RazorpaySuccessResponse) => {
          try {
            const verifyRes = await fetch("/api/payments/razorpay/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                orderNumber,
                trackingToken: trackingToken ?? undefined,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            if (!verifyRes.ok) {
              router.push(`/checkout/pending?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
              return;
            }
            if (!isBuyNow) bag.clear();
            router.push(`/checkout/success?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
          } catch {
            router.push(`/checkout/pending?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
          }
        },
        modal: {
          ondismiss: () => {
            setSubmitting(false);
            router.push(`/checkout/pending?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
          },
        },
      });

      rzp.on("payment.failed", () => {
        setSubmitting(false);
        router.push(`/checkout/failed?order=${encodeURIComponent(orderNumber)}${tokenQuery}`);
      });

      rzp.open();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Something went wrong while placing your order.");
      setSubmitting(false);
    }
  }

  const mobileItemCount = checkoutLines.reduce((n, l) => n + l.quantity, 0);
  const mobileDisplayTotal = activeQuote
    ? activeQuote.totalPaise
    : checkoutLines.reduce((n, l) => n + l.quantity * l.displayPricePaise, 0);

  return (
    <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-14">
      <details className="group border border-ink/20 bg-white/50 p-4 lg:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <span>Order summary ({mobileItemCount} {mobileItemCount === 1 ? "item" : "items"})</span>
            <Icon name="chevron" className="size-4 rotate-90 transition-transform group-open:-rotate-90" />
          </span>
          <span className="font-display text-lg">
            {quoteLoading ? "…" : `₹${(mobileDisplayTotal / 100).toLocaleString("en-IN")}`}
          </span>
        </summary>
        <div className="mt-4 border-t border-ink/15 pt-4">
          <OrderSummary quote={activeQuote} quoteLoading={quoteLoading} lines={checkoutLines}>
            <div className="mt-4 border-t border-ink/15 pt-4"><BagLines editable={false} lines={checkoutLines} /></div>
          </OrderSummary>
        </div>
      </details>

      <form id="checkout-form" className="grid gap-8" onSubmit={handleSubmit}>
        <p className="text-sm">
          Checking out as a guest. Already have an account?{" "}
          <Link href="/login" className="font-semibold underline">Sign in</Link>
        </p>

        <Section n={1} title="Contact">
          <TextField id="email" name="email" label="Email" type="email" autoComplete="email" inputMode="email" required hint="We'll send your order confirmation here." className="sm:col-span-2" />
          <TextField id="phone" name="phone" label="Mobile number" type="tel" autoComplete="tel-national" inputMode="tel" required pattern="[0-9+\s\-]{10,15}" title="Enter a 10-digit mobile number" hint="For delivery updates." className="sm:col-span-2" />
        </Section>

        <Section n={2} title="Delivery address">
          <TextField id="fullName" name="fullName" label="Full name" autoComplete="name" required className="sm:col-span-2" />
          <TextField id="address1" name="address1" label="Address line 1" autoComplete="address-line1" required className="sm:col-span-2" />
          <TextField id="address2" name="address2" label="Address line 2" autoComplete="address-line2" className="sm:col-span-2" />
          <TextField id="city" name="city" label="City / town" autoComplete="address-level2" required />
          <TextField id="pincode" name="pincode" label="PIN code" autoComplete="postal-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6} title="6-digit PIN code" />
          <SelectField
            id="state"
            name="state"
            label="State"
            autoComplete="address-level1"
            required
            value={stateCode}
            onChange={(e) => {
              setStateCode(e.target.value);
              setDistrict("");
            }}
            hint="Your state determines the shipping charge."
          >
            <option value="" disabled>Select state</option>
            {INDIA_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </SelectField>
          <SelectField
            id="district"
            name="district"
            label="District"
            required
            disabled={!stateCode}
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            hint={stateCode ? undefined : "Select a state first."}
          >
            <option value="" disabled>
              {stateCode ? "Select district" : "Select state first"}
            </option>
            {districtOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </SelectField>
          <TextAreaField id="notes" name="notes" label="Delivery notes" rows={3} maxLength={300} className="sm:col-span-2" />
        </Section>

        <Section n={3} title="Discount code">
          <div className="flex gap-2 sm:col-span-2">
            <div className="min-w-0 flex-1">
              <TextField
                id="coupon"
                label="Coupon code"
                autoCapitalize="characters"
                autoComplete="off"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              />
            </div>
            <Button
              variant="outline"
              className="mt-[1.65rem]"
              type="button"
              disabled={!couponInput.trim() || !stateCode || quoteLoading}
              onClick={() => {
                setCouponMessage(null);
                setAppliedCoupon(couponInput.trim());
              }}
            >
              Apply
            </Button>
            {appliedCoupon && (
              <Button
                variant="outline"
                className="mt-[1.65rem]"
                type="button"
                onClick={() => {
                  setAppliedCoupon(null);
                  setCouponInput("");
                  setCouponMessage(null);
                }}
              >
                Remove
              </Button>
            )}
          </div>
          <p className="text-sm sm:col-span-2" aria-live="polite">
            {couponMessage ?? (stateCode ? "Coupons are checked on our server." : "Select your delivery state first to apply a coupon.")}
          </p>
        </Section>

        <Section n={4} title="Payment">
          <label
            className={`flex min-h-14 cursor-pointer items-start gap-3 border p-4 sm:col-span-2 ${paymentMethod === "razorpay" ? "border-olive bg-white/50" : "border-ink/20 bg-white/25"}`}
          >
            <input
              type="radio"
              name="payment"
              value="razorpay"
              checked={paymentMethod === "razorpay"}
              onChange={() => handlePaymentMethodChange("razorpay")}
              className="mt-1 size-5 accent-olive"
            />
            <span>
              <span className="block font-semibold">Pay online (Razorpay)</span>
              <span className="block text-sm">
                {razorpayConfigured
                  ? "UPI, cards and net banking, processed securely by Razorpay after your server-calculated order total is confirmed."
                  : "Razorpay credentials are not yet configured in this environment. Placing an order will create a pending order awaiting payment configuration."}
              </span>
            </span>
          </label>

          <label
            className={`flex min-h-14 cursor-pointer items-start gap-3 border p-4 sm:col-span-2 ${paymentMethod === "cod" ? "border-olive bg-white/50" : "border-ink/20 bg-white/25"}`}
          >
            <input
              type="radio"
              name="payment"
              value="cod"
              checked={paymentMethod === "cod"}
              onChange={() => handlePaymentMethodChange("cod")}
              className="mt-1 size-5 accent-olive"
            />
            <span>
              <span className="block font-semibold">Cash on Delivery (COD)</span>
              <span className="block text-sm">
                Pay in cash or UPI at your doorstep. Payment due on delivery.
              </span>
            </span>
          </label>
        </Section>

        {(submitError || activeQuoteError) && (
          <p role="alert" className="border border-error/40 bg-error/10 p-4 text-sm text-error">
            {submitError ?? activeQuoteError}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={submitting || quoteLoading}>
          {submitting
            ? "Processing…"
            : paymentMethod === "cod"
              ? "Place COD order"
              : razorpayConfigured
                ? "Place order and pay"
                : "Place pending order"}{" "}
          <Icon name="arrow" />
        </Button>

        <p className="text-sm">
          By placing your order you agree to our <Link href="/terms" className="underline">terms</Link>,{" "}
          <Link href="/returns-refunds" className="underline">returns policy</Link> and{" "}
          <Link href="/privacy-policy" className="underline">privacy policy</Link>.
        </p>
      </form>

      <aside aria-label="Order summary" className="hidden lg:block lg:sticky lg:top-6">
        <OrderSummary quote={activeQuote} quoteLoading={quoteLoading} lines={checkoutLines}>
          <div className="mt-5 border-t border-ink/15 pt-5"><BagLines editable={false} lines={checkoutLines} /></div>
          {buyNowItem ? (
            <LinkButton href={`/products/${encodeURIComponent(buyNowItem.productSlug)}`} variant="outline" className="mt-2 w-full">
              Back to product
            </LinkButton>
          ) : (
            <LinkButton href="/cart" variant="outline" className="mt-2 w-full">Edit bag</LinkButton>
          )}
        </OrderSummary>
      </aside>
    </div>
  );
}
